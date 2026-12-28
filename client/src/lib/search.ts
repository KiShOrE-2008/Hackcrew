/** Fired to open the search over everything; RootLayout shows it, so it stays open while the page behind changes */
export const OPEN_SEARCH = 'hackcrew-open-search';

export const openSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH));
