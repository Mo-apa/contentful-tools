'use client';

import { Button } from '@/components/Button';
import { ErrorBox } from '@/components/ErrorBox';
import {  useState, useTransition } from 'react';

function getContentfulEntryId(url: string) {
    if (!url) {
        return null
    }
    const parts = url.split('/entries/');

    if (parts.length < 2) {
            return null
        }
    return parts[1].split(/[/?#]/)[0];
}



export default function Page() {
  const [url, setUrl] = useState('');
  const [targetEnv, setTargetEnv] = useState('');
  const [sourceEnv, setSourceEnv] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>();
  const [successMessage, setSuccessMessage] = useState<string | null>(null);


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setSuccessMessage(null);

    const entryId  = getContentfulEntryId(url);

    if (!entryId || !sourceEnv || !targetEnv) {
            setError('Please fill in all fields with a Contentful valid URL and environments.');
            setLoading(false);
            return;
    }

    const body = {
      entryId,
      sourceEnv: sourceEnv.trim(),
      targetEnv: targetEnv.trim(),
    };


    try {
        const res = await fetch('/api/sync-entry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        const data = await res.json();

        if (!res.ok) {
            setError(data.error || 'Unknown server error');
        } else {
            setError(null);
            setSuccessMessage(
                `Content Migration succeeded! Migrated entries: ${data.migratedEntries.length}. Synced assets: ${data.syncedAssets.length}.`
                );
            
        }
        } catch (err: any) {
            setError(err.message || 'Network error');
        } finally {
            setLoading(false);
        }
    }

  return (
    <div className="flex items-center justify-center w-full">
        <main className="page-container py-4">
            <form className="space-y-4" onSubmit={handleSubmit}>
                <h2> Enter the content link from Contentful </h2> 
                <div className="flex align-center p-4 border rounded-2xl border-primary">
                    <input
                        style={{flex: 1, border: 'none', outline: 'none'}}
                        type="url"
                        placeholder="Paste Contentful entry URL..."
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        required
                    />
                </div>

                <h2> Enter source environment </h2>  
                <div className="flex align-center p-4 border rounded-2xl border-primary">
                    <input
                        style={{flex: 1, border: 'none', outline: 'none'}}
                        type="text"
                        placeholder="Enter Source Contentful Env"
                        value={sourceEnv}
                        onChange={(e) => setSourceEnv(e.target.value)}
                        required
                    />
                </div>


                <h2> Enter  target environment </h2>  
                <div className="flex align-center p-4 border rounded-2xl border-primary">
                    <input
                        style={{flex: 1, border: 'none', outline: 'none'}}
                        type="text"
                        placeholder="Enter Target Contentful Env"
                        value={targetEnv}
                        onChange={(e) => setTargetEnv(e.target.value)}
                        required
                    />
                </div>


                <Button className="my-4"
                    isLoading={loading} 
                    disabled={loading}>
                        Merge content
                </Button>
            </form>


             {(error) &&
                <ErrorBox error={error}/>
            }

            {successMessage && (
                <div className="p-4 mt-4 border rounded-2xl border-green-500 bg-green-100 text-green-800">
                    {successMessage}
                </div>
                )}
      </main>
    </div>
  );
}
