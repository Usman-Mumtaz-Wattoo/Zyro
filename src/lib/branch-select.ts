export type BranchOption = { id: string; name: string };

/** Pick the working branch from a stored preference. The preference is never trusted on its own:
 * it only matches when it is one of the branches the member can access. null means "all my branches". */
export function pickBranch(branches: readonly BranchOption[], wanted: string | null | undefined): BranchOption | null {
  return branches.find(branch => branch.id === wanted) ?? null;
}
