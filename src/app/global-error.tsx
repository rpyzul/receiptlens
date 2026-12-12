'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/telemetry-client';

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    reportClientError({
      source: 'error-boundary',
      message: error.message || 'Unhandled root layout error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          backgroundColor: '#FAF7F2',
          color: '#1F1B16',
          fontFamily: 'system-ui, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        }}
      >
        <section
          style={{
            width: '100%',
            maxWidth: '420px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #C8BFB3',
            borderRadius: '10px',
            padding: '24px',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '22px', fontWeight: 600 }}>
            Something went wrong
          </h1>
          <p
            style={{
              margin: '0 0 16px',
              fontSize: '14px',
              lineHeight: 1.5,
              color: '#5C5346',
            }}
          >
            ReceiptLens encountered an application error. Reload the page to
            start a clean session.
          </p>

          {error.digest && (
            <p
              style={{
                margin: '0 0 16px',
                padding: '8px 12px',
                backgroundColor: '#F3EDE4',
                borderRadius: '6px',
                fontFamily: 'monospace',
                fontSize: '12px',
                color: '#5C5346',
              }}
            >
              Reference ID: {error.digest}
            </p>
          )}

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#0F6B4E',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                minHeight: '44px',
                padding: '10px 16px',
                borderRadius: '6px',
                border: '1px solid #C8BFB3',
                backgroundColor: '#FFFFFF',
                color: '#1F1B16',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Reload page
            </button>
          </div>
        </section>
      </body>
    </html>
  );
}
