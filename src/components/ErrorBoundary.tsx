import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F9FF] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#BFDBFE] rounded-xl p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#0F3D7A]">Something went wrong</h1>
            <p className="text-sm text-[#1E3A5F] leading-relaxed">
              ABI-KeyGen encountered an unexpected error while loading your workspace.
            </p>
            <pre className="p-3 text-xs font-mono bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg text-[#1E3A5F] overflow-x-auto max-h-36">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors"
            >
              Reload workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
