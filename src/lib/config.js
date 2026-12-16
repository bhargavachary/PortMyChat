// Public links shown in the panel footer. Edit here only.
export const LINKS = Object.freeze({
  repo: 'https://github.com/bhargavachary/PortMyChat',
  issues: 'https://github.com/bhargavachary/PortMyChat/issues/new',
  donate: 'https://buymeacoffee.com/bhargav.work'
});

export const LIMITS = Object.freeze({
  stashItems: 10,
  stashItemChars: 1_500_000,   // keeps chrome.storage.local well under its quota
  previewChars: 150_000,
  largeTokenWarning: 100_000
});
