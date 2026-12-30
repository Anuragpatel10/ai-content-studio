import '@fontsource-variable/inter';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/600.css';
import '@fontsource/noto-sans-devanagari/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, isRouteErrorResponse, Navigate, RouterProvider, useRouteError } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Shell from './Shell.jsx';
import { Banner, Btn, Page } from './ui.jsx';
import Home from './pages/Home.jsx';
import Videos from './pages/Videos.jsx';
import NewVideo from './pages/NewVideo.jsx';
import Workspace from './pages/Workspace.jsx';
import { Preview, Producing, Uploaded, Writing } from './pages/VideoStates.jsx';
import Movies from './pages/movies/Movies.jsx';
import Movie from './pages/movies/Movie.jsx';
import NewProduction from './pages/movies/NewProduction.jsx';
import Library from './pages/movies/Library.jsx';
import Team from './pages/movies/Team.jsx';
import Providers from './pages/movies/Providers.jsx';
import Memory from './pages/movies/Memory.jsx';
import VoiceStudio from './pages/voice/index.jsx';
import Series from './pages/Series.jsx';
import { CharacterEditor, Characters } from './pages/Characters.jsx';
import FilesPage from './pages/Files.jsx';
import Ideas from './pages/Ideas.jsx';
import LaunchPlan from './pages/LaunchPlan.jsx';
import Overnight from './pages/Overnight.jsx';
import { ChannelPage, Channels } from './pages/Channels.jsx';
import NetworkPage from './pages/Network.jsx';
import Analytics from './pages/Analytics.jsx';
import System from './pages/System.jsx';
import Guide from './pages/Guide.jsx';
import Theme from './pages/Theme.jsx';

function Oops() {
  const e = useRouteError();
  const missing = isRouteErrorResponse(e) && e.status === 404;
  return <main><Banner tone="bad" title={missing ? 'Page not found' : 'This page stopped working'} sub={missing ? 'Check the address.' : 'Reload to try again. Saved work is safe.'}><a className="btn primary" href="/">Go home</a></Banner></main>;
}
const Missing = () => <Page crumb="Not found" eyebrow="Studio" title="Page not found" sub="Check the address or start from Home."><Btn kind="primary" to="/">Go home</Btn></Page>;

const p = (path, element) => ({ path, element });
const router = createBrowserRouter([{
  element: <Shell />, errorElement: <Oops />,
  children: [
    p('/', <Home />), p('/videos', <Videos />), p('/videos/new', <NewVideo />),
    p('/videos/:id', <Navigate to="script" replace relative="path" />),
    p('/videos/:id/preview', <Preview />), p('/videos/:id/producing', <Producing />), p('/videos/:id/writing', <Writing />), p('/videos/:id/uploaded', <Uploaded />),
    p('/videos/:id/:tab', <Workspace />),
    p('/movies', <Movies />), p('/movies/new', <NewProduction />), p('/movies/agents', <Navigate to="/movies/team" replace />), p('/movies/library', <Library />),
    p('/movies/team', <Team />), p('/movies/providers', <Providers />), p('/movies/memory', <Memory />), p('/movies/:id', <Navigate to="overview" replace relative="path" />), p('/movies/:id/:tab', <Movie />),
    p('/voice-studio', <VoiceStudio />), p('/voice-studio/:tab', <VoiceStudio />), p('/voice-studio/:tab/:id', <VoiceStudio />),
    p('/series', <Series />), p('/characters', <Characters />), p('/characters/:id', <CharacterEditor />), p('/files', <FilesPage />),
    p('/ideas', <Ideas />), p('/ideas/:tab', <Ideas />), p('/launch-plan', <LaunchPlan />), p('/overnight', <Overnight />),
    p('/channels', <Channels />), p('/channels/:id', <ChannelPage />), p('/network', <NetworkPage />),
    p('/analytics', <Analytics />), p('/analytics/:tab', <Analytics />), p('/system', <System />), p('/system/:tab', <System />),
    p('/guide', <Guide />), p('/guide/:tab', <Guide />), p('/theme', <Theme />), p('/appearance', <Navigate to="/theme" replace />), p('*', <Missing />),
  ],
}]);

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 2000, retry: 1 } } });
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
