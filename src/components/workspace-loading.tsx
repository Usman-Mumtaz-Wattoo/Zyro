export function WorkspaceLoading({ label }: { label: string }) {
  return <main className="workspace workspace-panel" aria-busy="true">
    <p role="status">Loading {label}…</p>
    <div className="workspace-loading" aria-hidden="true">
      <span className="workspace-loading-title" />
      {Array.from({ length: 5 }, (_, i) => <span key={i} />)}
    </div>
  </main>;
}
