import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ExternalLink, Trophy } from 'lucide-react';
import { Wordmark } from '@/components/Navbar';
import { ErrorScreen } from '@/components/ErrorScreen';
import { PageSkeleton } from '@/components/Loading';
import { api, ApiError } from '@/lib/api';
import { OUTCOME_LABEL } from '@/lib/hackathon';
import { PROJECT_STATUS_META } from '@/lib/project';
import { PublicProject } from '@/lib/types';

/** The id of a YouTube video link, for playing it on the page; other videos stay a link */
function youtubeId(link: string) {
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/^(www|m)\./, '');
    const id = host === 'youtu.be' ? url.pathname.slice(1) : host === 'youtube.com' ? (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1]) : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** A project's shareable page at /p/:id, readable without an account */
export default function PublicProjectPage() {
  const id = useParams().id ?? '';
  const [project, setProject] = useState<PublicProject | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api
      .publicProject(id)
      .then((p) => {
        setProject(p);
        document.title = `${p.title} on Hackcrew`;
      })
      .catch((err) => (err instanceof ApiError && err.status === 404 ? setMissing(true) : setLoadError(err)));
    return () => {
      document.title = 'Hackcrew';
    };
  }, [id, reloadKey]);

  const video = project && youtubeId(project.links.videoUrl);
  const links = project
    ? [
        ['Live demo', project.links.demoUrl],
        ['Demo video', video ? '' : project.links.videoUrl],
        ['Code', project.links.repoUrl],
        ['Pitch deck', project.links.deckUrl],
      ].filter(([, href]) => /^https?:\/\//i.test(href))
    : [];

  return (
    <div className="min-h-dvh bg-paper">
      <header className="border-b border-rule">
        <div className="max-w-4xl mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-4">
          <Link to="/" className="rounded-md">
            <Wordmark />
          </Link>
          <Link to="/login?mode=signup" className="btn btn-secondary text-sm">
            <span className="sm:hidden">Sign up</span>
            <span className="hidden sm:inline">Share your own project</span>
          </Link>
        </div>
      </header>
      {loadError !== null ? (
        <ErrorScreen
          variant="inline"
          error={loadError}
          home={{ to: '/', label: 'Go to Hackcrew' }}
          onRetry={() => {
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
        />
      ) : missing ? (
        <main className="max-w-xl mx-auto px-6 py-20 text-center">
          <h1 className="font-display text-2xl font-semibold">Project not available</h1>
          <p className="mt-2 text-ink-2">This page is private or does not exist. Check the link with the person who shared it.</p>
        </main>
      ) : !project ? (
        <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <PageSkeleton layout="profile" label="Loading project" />
        </main>
      ) : (
        <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
          <div>
            <span className={`text-xs font-medium rounded-md px-2 py-0.5 ${PROJECT_STATUS_META[project.status].badge}`}>
              {PROJECT_STATUS_META[project.status].label}
            </span>
            <h1 className="mt-2 font-display text-3xl sm:text-5xl font-semibold tracking-tight break-words">{project.title}</h1>
            {project.tagline && <p className="mt-3 text-lg text-ink-2 max-w-prose">{project.tagline}</p>}
            {project.hackathon && (
              <p className="mt-3 inline-flex items-center gap-2 text-sm">
                <Trophy className={`w-4 h-4 ${project.hackathon.outcome === 'winner' ? 'text-warn' : 'text-ink-3'}`} aria-hidden="true" />
                Built for {project.hackathon.title}
                {project.hackathon.outcome !== 'pending' && `: ${project.hackathon.placement || OUTCOME_LABEL[project.hackathon.outcome]}`}
              </p>
            )}
            {links.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {links.map(([label, href], i) => (
                  <a key={label} href={href} target="_blank" rel="noopener noreferrer nofollow" className={`btn ${i === 0 ? 'btn-primary' : 'btn-secondary'}`}>
                    {label}
                    <ExternalLink className="w-4 h-4" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {video && (
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${video}`}
              title={`${project.title} demo video`}
              loading="lazy"
              allow="fullscreen; picture-in-picture"
              allowFullScreen
              className="w-full aspect-video rounded-2xl border border-rule bg-sunken"
            />
          )}

          {project.screenshots.length > 0 && (
            <section aria-label="Screenshots">
              <ul className="grid gap-3 sm:grid-cols-2">
                {project.screenshots.map((s) => (
                  <li key={s.id}>
                    <a href={api.showcaseImageUrl(project.id, s.id)} target="_blank" rel="noopener noreferrer">
                      <img src={api.showcaseImageUrl(project.id, s.id)} alt={s.name} loading="lazy" className="w-full rounded-2xl border border-rule bg-sunken" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {project.description && (
            <section aria-labelledby="about-heading">
              <h2 id="about-heading" className="font-display text-xl font-semibold">
                About
              </h2>
              <p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed text-ink-2 break-words">{project.description}</p>
            </section>
          )}

          <div className="grid gap-6 sm:grid-cols-2">
            {project.techStack.length > 0 && (
              <section aria-labelledby="stack-heading">
                <h2 id="stack-heading" className="font-display text-xl font-semibold">
                  Built with
                </h2>
                <ul className="mt-2 flex flex-wrap gap-1.5 text-sm">
                  {project.techStack.map((t) => (
                    <li key={t} className="rounded-md border border-rule px-2 py-0.5 text-ink-2">
                      {t}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section aria-labelledby="team-heading">
              <h2 id="team-heading" className="font-display text-xl font-semibold">
                Team
              </h2>
              <ul className="mt-2 space-y-1">
                {project.team.map((p) => (
                  <li key={`${p.name}-${p.handle}`}>
                    {p.handle ? (
                      <Link to={`/u/${p.handle}`} className="tap-area text-accent hover:underline">
                        {p.name}
                      </Link>
                    ) : (
                      p.name
                    )}
                  </li>
                ))}
                {project.others > 0 && (
                  <li className="text-ink-3">
                    and {project.others} {project.others === 1 ? 'teammate' : 'teammates'}
                  </li>
                )}
              </ul>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
