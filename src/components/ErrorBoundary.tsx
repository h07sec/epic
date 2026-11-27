import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F9F8F6] text-[#171614] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E4E0D8] p-8">
            <p className="text-xs uppercase tracking-[0.2em] text-[#8C6239] mb-2">
              Epic Walls
            </p>
            <h1 className="font-display text-3xl font-semibold mb-3">
              Something interrupted your session
            </h1>
            <p className="text-sm text-[#656059] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-medium bg-[#171614] text-white hover:bg-[#2d2a26] transition-colors cursor-pointer"
            >
              Reload Storefront
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
