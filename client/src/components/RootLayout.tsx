import { useEffect, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation, useRouteError } from 'react-router';
import { reportError } from '@/lib/monitoring';
import { LoadingBar } from './Loading';
import { ErrorScreen } from './ErrorScreen';
import { UpdateNotice } from './InstallApp';
import { AppUpdateNotice } from './AppUpdateNotice';
import { SearchHost } from './SearchEverything';
import { ConnectionBar } from './ConnectionBar';

/** Wraps every page: the loading bar along the top, the offline bar, and scroll restored when going back */
export function RootLayout() {
  // Going from one hackathon or project (or a task on it) straight to another, from the search, starts a fresh page
  const { pathname, search } = useLocation();
  const comments = new URLSearchParams(search).get('comments');
  const [page, setPage] = useState({ pathname, comments, key: 0 });
  if (page.pathname !== pathname || page.comments !== comments) {
    // Pages take ?comments= out of the address once they have read it: that is still the same page
    const fresh = page.pathname !== pathname || comments !== null;
    setPage({ pathname, comments, key: page.key + Number(fresh) });
  }
  return (
    <>
      <LoadingBar />
      <ConnectionBar />
      <Outlet key={page.key} />
      <SearchHost />
      <UpdateNotice />
      <AppUpdateNotice />
      <ScrollRestoration />
    </>
  );
}

/** Any error a page throws or a loader reports, shown with the screen for its kind */
export function RouteError() {
  const error = useRouteError();
  // Pages that are simply not there, or need a sign-in, are not errors worth reporting
  useEffect(() => {
    const status = (error as { status?: number })?.status;
    if (!status || status >= 500) reportError(error);
  }, [error]);
  return <ErrorScreen error={error} />;
}
