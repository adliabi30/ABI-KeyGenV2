import { USER_ALLOWED_SCOPES } from '../lib/previewSandbox';
import { API_SCOPES } from '../types/apiKeys';

export function ScopesReferenceView() {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#BFDBFE] rounded-xl p-6">
        <h2 className="text-base font-semibold text-[#0F3D7A]">Least-privilege access model</h2>
        <p className="text-sm text-[#1E3A5F] mt-1 max-w-3xl leading-relaxed">
          Assign only the minimum scopes each integration needs. Every issued key is hashed with SHA-256 upon creation and verified in constant time against incoming <code className="font-mono text-xs text-[#1565C0]">Authorization: Bearer</code> headers.
        </p>
      </div>

      <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#BFDBFE] bg-[#EFF6FF] text-xs font-medium text-[#1565C0]">
                <th className="py-3 pl-6 pr-4">Scope identifier</th>
                <th className="py-3 px-4">Access level</th>
                <th className="py-3 px-4">Dashboard</th>
                <th className="py-3 px-4">Permitted endpoints</th>
                <th className="py-3 pl-4 pr-6">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DBEAFE] text-sm">
              {API_SCOPES.map((scope) => {
                const userAvailable = USER_ALLOWED_SCOPES.includes(scope.id);
                return (
                  <tr key={scope.id} className="hover:bg-[#EFF6FF]/60 transition-colors">
                    <td className="py-4 pl-6 pr-4 font-mono text-xs font-medium text-[#0F3D7A] whitespace-nowrap">
                      {scope.id}
                    </td>
                    <td className="py-4 px-4 text-xs whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          scope.risk === 'Critical'
                            ? 'text-[#DC2626]'
                            : scope.risk === 'Elevated'
                              ? 'text-[#D97706]'
                              : 'text-[#1E3A5F]'
                        }`}
                      >
                        {scope.risk}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-xs font-medium whitespace-nowrap text-[#1565C0]">
                      {userAvailable ? 'User & Admin' : 'Admin only'}
                    </td>
                    <td className="py-4 px-4 font-mono text-xs text-[#1565C0] whitespace-nowrap">
                      {scope.endpoints.join(' · ')}
                    </td>
                    <td className="py-4 pl-4 pr-6 text-[#1E3A5F]">
                      {scope.description}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
