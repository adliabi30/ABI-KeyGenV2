import { API_SCOPES } from '../types/apiKeys';

export function ScopesReferenceView() {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">Least-privilege access model</h2>
        <p className="text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
          Assign only the minimum scopes each integration needs. Every issued key is hashed with SHA-256 upon creation and verified in constant time against incoming <code className="font-mono text-xs text-slate-800">Authorization: Bearer</code> headers.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <th className="py-3 pl-6 pr-4">Scope identifier</th>
              <th className="py-3 px-4">Access level</th>
              <th className="py-3 px-4">Permitted endpoints</th>
              <th className="py-3 pl-4 pr-6">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm">
            {API_SCOPES.map((scope) => (
              <tr key={scope.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="py-4 pl-6 pr-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                  {scope.id}
                </td>
                <td className="py-4 px-4 text-xs whitespace-nowrap">
                  <span
                    className={`font-medium ${
                      scope.risk === 'Critical'
                        ? 'text-[#DC2626]'
                        : scope.risk === 'Elevated'
                          ? 'text-[#D97706]'
                          : 'text-slate-700'
                    }`}
                  >
                    {scope.risk}
                  </span>
                </td>
                <td className="py-4 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                  {scope.endpoints.join(' · ')}
                </td>
                <td className="py-4 pl-4 pr-6 text-slate-600">
                  {scope.description}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
