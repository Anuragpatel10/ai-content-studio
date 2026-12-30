/** AI Voice Studio: voices with feeling, made on this computer. One address for each section. */
import { Navigate, useParams } from 'react-router';
import { Page, Tabs } from '../../ui.jsx';
import { Dashboard, History, Models, Settings } from './admin.jsx';
import { Editor } from './editor.jsx';
import { Dialogue, Scenes, Script } from './scripts.jsx';
import { Emotions, Speak } from './speak.jsx';
import { Cast, Clone, Library } from './voices.jsx';
import { VS } from './parts.jsx';

const TABS = {
  dashboard: ['Dashboard', 'What is being spoken, and where to begin.', Dashboard],
  speech: ['Text to Speech', 'Turn a text into a voice. Long texts are spoken in parts and joined.', Speak],
  feelings: ['Emotional Voice Studio', 'Hear one line in different feelings and choose the best.', Emotions, 'Feelings'],
  clone: ['Voice Cloning', 'Copy your own voice, or one you have permission for.', Clone],
  voices: ['Voice Library', 'All saved voices.', Library],
  characters: ['Character Voice Manager', 'One fixed voice for each character.', Cast, 'Characters'],
  dialogue: ['Multi-Speaker Dialogue', 'Several speakers in one recording.', Dialogue, 'Dialogue'],
  script: ['Script to Voice', 'From a script or a video to finished voices.', Script],
  scenes: ['Scene Audio Manager', 'Which voice each scene of a video has.', Scenes, 'Scene Audio'],
  editor: ['Audio Editor', 'Cut, fade, move, and add music.', Editor],
  models: ['Model Manager', 'The speech models on this computer.', Models],
  history: ['Generation History', 'Everything that was made.', History, 'History'],
  settings: ['Voice Settings', 'How the voice studio works.', Settings, 'Settings'],
};
export default function VoiceStudio() {
  const { tab = 'dashboard' } = useParams();
  if (!Object.hasOwn(TABS, tab)) return <Navigate to={VS} replace />;
  const [name, sub, Section] = TABS[tab];
  return <Page crumb={`AI Voice Studio / ${name}`} eyebrow="Make / AI Voice Studio" title={name === 'Dashboard' ? 'AI Voice Studio' : name} sub={sub}><Tabs items={Object.entries(TABS).map(([k, [name, , , label = name]]) => [k === 'dashboard' ? VS : `${VS}/${k}`, label, k === tab])} /><Section key={tab} /></Page>;
}
