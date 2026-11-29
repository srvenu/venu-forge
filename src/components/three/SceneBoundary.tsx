import { Component, type ReactNode } from "react";

/** Keeps a WebGL/model failure from blanking the whole page. */
export default class SceneBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/60">
          <div>
            <p>The 3D scene could not start on this device.</p>
            <p className="mt-2 text-xs text-white/35">{this.state.error.message}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
