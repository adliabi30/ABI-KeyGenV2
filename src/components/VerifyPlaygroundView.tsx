import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, Play } from 'lucide-react';
import { API_SCOPES, type ApiScope, type VerifyKeyResult } from '../types/apiKeys';

interface VerifyPlaygroundViewProps {
  initialToken: string;
  onVerificationComplete: () => void;
}

type SnippetLang = 'curl' | 'typescript' | 'python';

export function VerifyPlaygroundView({
  initialToken,
  onVerificationComplete,
}: VerifyPlaygroundViewProps) {
  const [token, setToken] = useState(initialToken);
  const [showToken, setShowToken] = useState(false);
  const [requiredScope, setRequiredScope] = useState<string>('');
  const [simulatedIp, setSimulatedIp] = useState('');
  const [includeRealTokenInSnippet, setIncludeRealTokenInSnippet] = useState(false);
  const [snippetLang, setSnippetLang] = useState<SnippetLang>('curl');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<VerifyKeyResult | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  useEffect(() => {
    if (initialToken) {
      setToken(initialToken);
    }
  }, [initialToken]);

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const response = await fetch('/api/v1/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
        },
        body: JSON.stringify({
          ...(requiredScope ? { requiredScope } : {}),
          ...(simulatedIp.trim() ? { simulatedIp: simulatedIp.trim() } : {}),
        }),
      });
      const data = (await response.json()) as Omit<VerifyKeyResult, 'statusCode'>;
      setResult({
        ...data,
        statusCode: response.status,
      });
      onVerificationComplete();
    } catch {
      setResult({
        valid: false,
        statusCode: 500,
        latencyMs: 0,
        code: 'network_error',
        error: 'Unable to reach /api/v1/verify endpoint.',
        verifiedAt: new Date().toISOString(),
      });
    } finally {
      setSending(false);
    }
  };

  const displayToken =
    includeRealTokenInSnippet && token.trim() ? token.trim() : 'ks_live_your_secret_key';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://api.example.com';

  const payloadBody = requiredScope
    ? JSON.stringify({ requiredScope })
    : '{}';

  const snippetMap: Record<SnippetLang, string> = {
    curl: `curl -X POST "${origin}/api/v1/verify" \\
  -H "Authorization: Bearer ${displayToken}" \\
  -H "Content-Type: application/json" \\
  -d '${payloadBody}'`,
    typescript: `const response = await fetch('${origin}/api/v1/verify', {
  method: 'POST',
  headers: {
    'Authorization': \`Bearer \${process.env.ABI_KEYGEN_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(${requiredScope ? `{ requiredScope: '${requiredScope}' }` : '{}'}),
});

const verification = await response.json();`,
    python: `import os
import requests

response = requests.post(
    "${origin}/api/v1/verify",
    headers={
        "Authorization": f"Bearer {os.environ['ABI_KEYGEN_API_KEY']}",
        "Content-Type": "application/json",
    },
    json=${requiredScope ? `{"requiredScope": "${requiredScope}"}` : '{}'},
)
print(response.status_code, response.json())`,
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippetMap[snippetLang]);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Live Bearer verifier</h2>
          <p className="text-sm text-slate-500 mt-1">
            Send a real verification request against <code className="font-mono text-xs text-slate-700">/api/v1/verify</code> to validate signatures, scopes, IP rules, and rate limits.
          </p>
        </div>

        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="verify-token-input" className="text-xs font-medium text-slate-700">
                API secret key
              </label>
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
              >
                {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showToken ? 'Hide' : 'Reveal'}
              </button>
            </div>
            <input
              id="verify-token-input"
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste ks_live_... or ks_test_... key"
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            {!token && (
              <p className="text-xs text-slate-500 mt-1.5">
                Tip: Create a new key or rotate an existing one to obtain a testable secret.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="verify-scope-select" className="block text-xs font-medium text-slate-700 mb-1.5">
              Required scope check <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <select
              id="verify-scope-select"
              value={requiredScope}
              onChange={(e) => setRequiredScope(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="">Any valid key (authentication only)</option>
              {API_SCOPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="verify-ip-input" className="block text-xs font-medium text-slate-700 mb-1.5">
              Simulated caller IP <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="verify-ip-input"
              type="text"
              value={simulatedIp}
              onChange={(e) => setSimulatedIp(e.target.value)}
              placeholder="e.g. 35.192.10.18"
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors"
          >
            <Play className="w-4 h-4" />
            {sending ? 'Verifying...' : 'Send verification request'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">Server response</span>
            {result ? (
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                <span className={result.valid ? 'text-[#16A34A] font-semibold' : 'text-[#DC2626] font-semibold'}>
                  HTTP {result.statusCode} {result.valid ? 'OK' : 'Denied'}
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-500">{result.latencyMs.toFixed(2)} ms</span>
              </div>
            ) : (
              <span className="text-xs text-slate-400">Awaiting request</span>
            )}
          </div>

          <div className="p-5">
            {result ? (
              <pre className="bg-slate-950 text-slate-100 rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
                {JSON.stringify(result, null, 2)}
              </pre>
            ) : (
              <div className="py-10 text-center text-sm text-slate-500">
                Submit a Bearer token on the left to inspect the live hash match, scope check, and rate-limit headers.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['curl', 'typescript', 'python'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setSnippetLang(lang)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    snippetLang === lang
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'curl' ? 'cURL' : lang === 'typescript' ? 'TypeScript' : 'Python'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              {snippetLang === 'curl' && token.trim() && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRealTokenInSnippet}
                    onChange={(e) => setIncludeRealTokenInSnippet(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  Show pasted key
                </label>
              )}
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
              >
                {copiedSnippet ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSnippet ? 'Copied' : 'Copy snippet'}
              </button>
            </div>
          </div>

          <div className="p-5">
            <pre className="bg-slate-950 text-slate-100 rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
              {snippetMap[snippetLang]}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
