import { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import type { ApiKeyRecord } from '../types/apiKeys';

interface UserQuickStartStripProps {
  latestKey?: ApiKeyRecord;
  onOpenVerify: () => void;
}

export function UserQuickStartStrip({
  latestKey,
  onOpenVerify,
}: UserQuickStartStripProps) {
  const [copied, setCopied] = useState(false);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://abi-keygen.pages.dev';
  const placeholderPrefix = latestKey
    ? `${latestKey.prefix}...${latestKey.lastFour}`
    : 'ks_test_your_api_key';

  const curlSnippet = `curl -X POST "${origin}/api/v1/verify" \\\n  -H "Authorization: Bearer ${placeholderPrefix}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"requiredScope": "read:projects"}'`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-[#DBEAFE] bg-[#EFF6FF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0F3D7A]">
            Panduan Integrasi Cepat (User API)
          </h2>
          <p className="text-xs text-[#3B6EA5] mt-0.5">
            Gunakan header Bearer untuk autentikasi request aplikasi Anda. Kuota standar user hingga 5.000 req/min.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FFC107] hover:bg-[#FFA000] text-[#0F3D7A] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Tersalin' : 'Salin Contoh'}
          </button>
          <button
            type="button"
            onClick={onOpenVerify}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Terminal className="w-3.5 h-3.5" />
            Uji Token
          </button>
        </div>
      </div>

      <div className="p-5">
        <pre className="bg-[#0F3D7A] text-white rounded-lg p-4 text-xs font-mono overflow-x-auto leading-relaxed">
          {curlSnippet}
        </pre>
      </div>
    </div>
  );
}
