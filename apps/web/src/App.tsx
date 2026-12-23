import { useEffect, useState } from 'react';
import { describeHealth, type Health } from './health.js';

// Placeholder screen. The real app shell and design tokens arrive in #3.
export function App() {
  const [health, setHealth] = useState<Health | 'error' | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? (res.json() as Promise<Health>) : Promise.reject(new Error(res.statusText))))
      .then(setHealth, () => setHealth('error'));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>PigeonLab</h1>
      <p>{describeHealth(health)}</p>
    </main>
  );
}
