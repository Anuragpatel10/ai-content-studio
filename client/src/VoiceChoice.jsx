import { Link } from 'react-router';
import { AudioLines, Volume2 } from 'lucide-react';
import { useGet } from './api.js';
import { Opt } from './ui.jsx';

/** Whether the AI Voice Studio can speak, and whether new work uses it by itself. */
export const useUsual = () => useGet('/voice-studio/usual', { staleTime: 15_000 }).data;

/** Who speaks: the simple voices or the AI Voice Studio. `feeling` is true, false, or undefined while the default is loading. */
export default function VoiceChoice({ feeling, onChange, usual, simple = 'Quick and clear. Three voices.', disabled, label = 'Voices' }) {
  const off = !!usual && !usual.ready;
  return (
    <div className="field" role="group" aria-label={label}>
      {label && <span>{label}</span>}
      <div className="split nv-opts">
        <Opt on={feeling === true} icon={AudioLines} title="With feeling" sub="Sad, happy or excited, and a voice for each character. Takes longer." disabled={disabled || (off && !feeling)} onClick={() => onChange(true)} />
        <Opt on={feeling === false} icon={Volume2} title="Simple" sub={simple} disabled={disabled} onClick={() => onChange(false)} />
      </div>
      {off ? <small>Voices with feeling need a speech model. <Link className="lnk" to="/voice-studio/models">Install it in the AI Voice Studio</Link></small>
        : feeling && usual && <small>{usual.narrator ? `“${usual.narrator}” reads the story` : 'A narrator voice is made the first time'}. Characters without a voice are read by the narrator. <Link className="lnk" to="/voice-studio/characters" target="_blank">Choose voices in a new tab</Link></small>}
    </div>
  );
}
