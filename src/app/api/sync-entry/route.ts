import { NextRequest, NextResponse } from 'next/server';
import {applyContentDiff} from "@/contentful/services/apply-content-diff";
import {delay} from "@/contentful/utils/utils";
import {syncAssets} from "@/contentful/services/sync-assets";
import { getContentfulSpace } from '@/contentful/services/space-provider';
import { generateContentDiff, RawBackportScript } from '@/contentful/services/generate-content-diff';

const PREVIEW_TOKEN = process.env.PREVIEW_TOKEN!;
const SPACE_ID = process.env.SPACE_ID!;
const API_DELAY = 400; 


async function fetchEntryWithLinks(
  spaceId: string,
  env: string,
  entryId: string,
  previewToken: string,
  visitedEntries = new Set<string>(),
  collectedAssets = new Set<string>()
): Promise<{ visitedEntries: Set<string>, collectedAssets: Set<string> }> {
  if (visitedEntries.has(entryId)) return { visitedEntries, collectedAssets };
  visitedEntries.add(entryId);

  const url = `https://preview.contentful.com/spaces/${spaceId}/environments/${env}/entries/${entryId}?access_token=${previewToken}`;
  const res = await fetch(url);

  if (!res.ok) throw new Error(`Failed to fetch entry ${entryId}: ${res.statusText}`);
  const entry = await res.json();

  async function traverse(obj: any) {
    if (!obj || typeof obj !== "object") return;

    if (obj?.sys?.type === "Link") {
      if (obj.sys.linkType === "Entry") {
        await fetchEntryWithLinks(spaceId, env, obj.sys.id, previewToken, visitedEntries, collectedAssets);
      } else if (obj.sys.linkType === "Asset") {
        collectedAssets.add(obj.sys.id);
      }
    }

    for (const value of Object.values(obj)) {
      await traverse(value);
    }
  }

  await traverse(entry.fields);

  return { visitedEntries, collectedAssets };
}


async function ensurePublished(entryIds: Set<string>, targetEnv: any) {
  for (const entryId of entryIds) {
    try {
     const res = await fetch(
        `https://api.contentful.com/spaces/${SPACE_ID}/environments/${targetEnv.name}/entries/${entryId}`,
        {
            headers: {
            Authorization: `Bearer ${process.env.CMA_TOKEN!}`,
            'Content-Type': 'application/vnd.contentful.management.v1+json'
            }
        }
        );

      if (res.status === 404) continue; 

      const entry = await res.json();

      if (!entry.sys.publishedVersion) {
        await fetch(
          `https://api.contentful.com/spaces/${SPACE_ID}/environments/${targetEnv.name}/entries/${entryId}/published`,
          {
            method: 'PUT',
            headers: {
              'Authorization': `Bearer ${process.env.CMA_TOKEN!}`,
              'Content-Type': 'application/vnd.contentful.management.v1+json',
              'X-Contentful-Version': entry.sys.version.toString(),
            },
          }
        );
        await delay(API_DELAY);
      }
    } catch (err) {
      console.error(`Error checking/publishing entry ${entryId}:`, err);
    }
  }
}

async function getExistingEntryIds(entryIds: Set<string>, targetEnvName: string) {
  const existingEntries: string[] = [];
  await Promise.all(
    Array.from(entryIds).map(async id => {
      const res = await fetch(
        `https://preview.contentful.com/spaces/${SPACE_ID}/environments/${targetEnvName}/entries/${id}?access_token=${PREVIEW_TOKEN}`
      );
      if (res.ok) existingEntries.push(id);
    })
  );
  return new Set(existingEntries);
}


export async function POST(req: NextRequest) {
  try {
    const { entryId, sourceEnv, targetEnv } = await req.json();
    if (!entryId || !sourceEnv || !targetEnv) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
    }

    const space = await getContentfulSpace();
    const environments = await space.getEnvironments();
    const contentfulSourceEnv = environments.items.find((e) => e.name === sourceEnv);
    const contentfulTargetEnv = environments.items.find((e) => e.name === targetEnv);

    if (!contentfulSourceEnv || !contentfulTargetEnv) {
      return NextResponse.json({ error: "Invalid source or target environment" }, { status: 400 });
    }

    const {visitedEntries, collectedAssets} = await fetchEntryWithLinks(
      space.sys.id,
      sourceEnv,
      entryId,
      PREVIEW_TOKEN
    );


     await ensurePublished(visitedEntries, contentfulTargetEnv);

    const fullScript: RawBackportScript = await generateContentDiff(space, sourceEnv, targetEnv);

    const existingEntryIds = await getExistingEntryIds(visitedEntries, targetEnv);

 
   const filteredScript: RawBackportScript = {
      ...fullScript,
      items: fullScript.items
        .filter(i => i.entity?.sys?.id && visitedEntries.has(i.entity.sys.id))
        .map(i => {
          const id = i.entity.sys.id;
          if (existingEntryIds.has(id)) {
            return { ...i, operation: 'update' }; 
          }
          return i; 
        }),
    };

    
    const filteredScriptJson = JSON.stringify(filteredScript);
     
    if (collectedAssets.size > 0) {
      const assetScript = JSON.stringify({
        items: Array.from(collectedAssets).map(id => ({
          sys: { id, linkType: "Asset", type: "Link" }
        }))
      });
      await syncAssets(contentfulSourceEnv, contentfulTargetEnv, assetScript);
      await delay(API_DELAY);
    }


    await applyContentDiff(space, targetEnv, filteredScriptJson);

    return NextResponse.json({
      success: true,
      entryId,
      migratedEntries: Array.from(visitedEntries),
      syncedAssets: Array.from(collectedAssets)
    });

  } catch (err: any) {
    console.error(err);
    return NextResponse.json({ error: err.message || "Unknown error" }, { status: 500 });
  }
}
