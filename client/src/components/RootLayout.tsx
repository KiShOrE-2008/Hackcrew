import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useRouteError } from 'react-router';
import { reportError } from '@/lib/monitoring';
import { LoadingBar } from './Loading';
import { ErrorScreen } from './ErrorScreen';
import { UpdateNotice } from './InstallApp';
import { ConnectionBar } from './ConnectionBar';

/** Wraps every page: the loading bar along the top, the offline bar, and scroll restored when going back */
export function RootLayout() {
  return (
    <>
      <LoadingBar />
      <ConnectionBar />
      <Outlet />
      <UpdateNotice />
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
