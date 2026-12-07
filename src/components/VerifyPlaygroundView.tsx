import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, Play } from 'lucide-react';
import { API_SCOPES, type VerifyKeyResult } from '../types/apiKeys';

interface VerifyPlaygroundViewProps {
  initialToken: string;
  onVerificationComplete: (result: VerifyKeyResult, requiredScope: string, simulatedIp: string) => void;
  onLocalVerify?: (token: string, requiredScope: string, simulatedIp: string) => Promise<VerifyKeyResult>;
  onStaticFallbackVerify?: (token: string, requiredScope: string, simulatedIp: string) => Promise<VerifyKeyResult>;
}

type SnippetLang = 'curl' | 'typescript' | 'python';

export function VerifyPlaygroundView({
  initialToken,
  onVerificationComplete,
  onLocalVerify,
  onStaticFallbackVerify,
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
      if (onLocalVerify) {
        const localResult = await onLocalVerify(token, requiredScope, simulatedIp.trim());
        setResult(localResult);
        onVerificationComplete(localResult, requiredScope, simulatedIp.trim());
        return;
      }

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

      const contentType = response.headers.get('content-type') || '';
      if ((response.status === 404 || response.status === 405 || !contentType.includes('application/json')) && onStaticFallbackVerify) {
        const fallbackResult = await onStaticFallbackVerify(token, requiredScope, simulatedIp.trim());
        setResult(fallbackResult);
        onVerificationComplete(fallbackResult, requiredScope, simulatedIp.trim());
        return;
      }

      const data = (await response.json()) as Omit<VerifyKeyResult, 'statusCode'>;
      const fullResult: VerifyKeyResult = {
        ...data,
        statusCode: response.status,
      };
      setResult(fullResult);
      onVerificationComplete(fullResult, requiredScope, simulatedIp.trim());
    } catch {
      if (onStaticFallbackVerify) {
        const fallbackResult = await onStaticFallbackVerify(token, requiredScope, simulatedIp.trim());
        setResult(fallbackResult);
        onVerificationComplete(fallbackResult, requiredScope, simulatedIp.trim());
        return;
      }

      const errResult: VerifyKeyResult = {
        valid: false,
        statusCode: 500,
        latencyMs: 0,
        code: 'network_error',
        error: 'Unable to reach /api/v1/verify endpoint.',
        verifiedAt: new Date().toISOString(),
      };
      setResult(errResult);
      onVerificationComplete(errResult, requiredScope, simulatedIp.trim());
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
      <div className="lg:col-span-5 bg-white border border-[#BFDBFE] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[#0F3D7A]">Live Bearer verifier</h2>
          <p className="text-sm text-[#1E3A5F] mt-1">
            Send a verification request against <code className="font-mono text-xs text-[#1565C0]">/api/v1/verify</code> to validate signatures, scopes, IP rules, and rate limits.
          </p>
        </div>

        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="verify-token-input" className="text-xs font-medium text-[#1E3A5F]">
                API secret key
              </label>
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-[#1565C0] hover:text-[#1976D2]"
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
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
            />
            {!token && (
              <p className="text-xs text-[#4A6B94] mt-1.5">
                Tip: Create a new key or rotate an existing one to obtain a testable secret.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="verify-scope-select" className="block text-xs font-medium text-[#1E3A5F] mb-1.5">
              Required scope check <span className="text-[#4A6B94] font-normal">(optional)</span>
            </label>
            <select
              id="verify-scope-select"
              value={requiredScope}
              onChange={(e) => setRequiredScope(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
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
            <label htmlFor="verify-ip-input" className="block text-xs font-medium text-[#1E3A5F] mb-1.5">
              Simulated caller IP <span className="text-[#4A6B94] font-normal">(optional)</span>
            </label>
            <input
              id="verify-ip-input"
              type="text"
              value={simulatedIp}
              onChange={(e) => setSimulatedIp(e.target.value)}
              placeholder="e.g. 35.192.10.18"
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] disabled:opacity-60 rounded-lg transition-colors"
          >
            <Play className="w-4 h-4" />
            {sending ? 'Verifying...' : 'Send verification request'}
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#DBEAFE] bg-[#EFF6FF] flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0F3D7A]">Server response</span>
            {result ? (
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                <span className={result.valid ? 'text-[#16A34A] font-semibold' : 'text-[#DC2626] font-semibold'}>
                  HTTP {result.statusCode} {result.valid ? 'OK' : 'Denied'}
                </span>
                <span aria-hidden="true" className="text-[#93C5FD]">·</span>
                <span className="text-[#4A6B94]">{result.latencyMs.toFixed(2)} ms</span>
              </div>
            ) : (
              <span className="text-xs text-[#4A6B94]">Awaiting request</span>
            )}
          </div>

          <div className="p-5">
            {result ? (
              <pre className="bg-[#0F3D7A] text-white rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
                {JSON.stringify(result, null, 2)}
              </pre>
            ) : (
              <div className="py-10 text-center text-sm text-[#4A6B94]">
                Submit a Bearer token on the left to inspect the live hash match, scope check, and rate-limit headers.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[#DBEAFE] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EFF6FF] border border-[#DBEAFE] rounded-lg">
              {(['curl', 'typescript', 'python'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setSnippetLang(lang)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    snippetLang === lang
                      ? 'bg-[#1976D2] text-white shadow-xs'
                      : 'text-[#1E3A5F] hover:text-[#1565C0]'
                  }`}
                >
                  {lang === 'curl' ? 'cURL' : lang === 'typescript' ? 'TypeScript' : 'Python'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              {snippetLang === 'curl' && token.trim() && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[#1E3A5F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRealTokenInSnippet}
                    onChange={(e) => setIncludeRealTokenInSnippet(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#93C5FD] text-[#1976D2]"
                  />
                  Show pasted key
                </label>
              )}
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FFC107] hover:bg-[#FFA000] text-[#0F3D7A] rounded-md transition-colors whitespace-nowrap"
              >
                {copiedSnippet ? <Check className="w-3.5 h-3.5 text-[#0F3D7A]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSnippet ? 'Copied' : 'Copy snippet'}
              </button>
            </div>
          </div>

          <div className="p-5">
            <pre className="bg-[#0F3D7A] text-white rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
              {snippetMap[snippetLang]}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
