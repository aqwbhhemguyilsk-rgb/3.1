import React, {Component, type ReactNode} from 'react';
import {AlertTriangle, RefreshCw} from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: 'fullscreen' | 'inline';
  label?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.warn(
      `[Luna ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`,
      error,
      info.componentStack
    );
  }

  private handleRetry = (): void => {
    this.setState({hasError: false, errorMessage: ''});
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.variant === 'inline') {
      return (
        <div
          role="alert"
          className="flex items-center justify-between gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/[0.08] px-3 py-2 text-[12px] text-rose-100 backdrop-blur-md"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
            <span className="truncate">
              {this.props.label
                ? `Не удалось отобразить: ${this.props.label}`
                : 'Ошибка отображения блока'}
            </span>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="shrink-0 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/18 cursor-pointer"
          >
            Повторить
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="flex min-h-[100dvh] w-full items-center justify-center bg-[linear-gradient(160deg,#040812_0%,#071426_50%,#0c233d_100%)] p-5 text-[#F3F4F6]"
      >
        <div className="w-full max-w-[380px] rounded-[28px] border border-white/[0.16] bg-[linear-gradient(155deg,rgba(255,255,255,0.08)_0%,rgba(12,18,32,0.72)_100%)] p-6 text-center shadow-[0_28px_64px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-300">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="font-display text-[19px] font-semibold tracking-tight text-white">
            Произошла ошибка
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-[#CBD5E1]">
            Часть интерфейса неожиданно остановилась. Можно попробовать восстановить её или перезагрузить приложение.
          </p>
          {this.state.errorMessage && (
            <p className="mt-3 max-h-20 overflow-y-auto rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2 text-left font-mono text-[11px] text-rose-200/85 break-words">
              {this.state.errorMessage}
            </p>
          )}
          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-white/[0.16] bg-white/[0.08] text-[13px] font-medium text-white transition hover:bg-white/[0.14] active:scale-[0.98] cursor-pointer"
            >
              Повторить
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-[rgba(186,230,253,0.45)] bg-[linear-gradient(135deg,#7DD3FC_0%,#38BDF8_55%,#0EA5E9_100%)] text-[13px] font-semibold text-[#041220] shadow-[0_10px_24px_rgba(14,165,233,0.28)] transition hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Перезагрузить</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
