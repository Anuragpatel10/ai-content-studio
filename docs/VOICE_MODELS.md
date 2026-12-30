# Speech models compared

Read on 30 December 2026 from the official model pages on Hugging Face and the VoxCPM documentation. **Only VoxCPM2 and Supertonic 3 were run on this computer.** Everything about the other models is what their makers write, and "not stated" means that the page does not say it. The pages of the two AI4Bharat models open only after an access request, so their columns come from public information about them and are less certain.

The computer: NVIDIA RTX 4060 Laptop with 8 GB of video memory, 11 GB of memory in WSL.

## Result

**VoxCPM2** is the main model. It is the only one found that has all of these: a licence that allows videos that earn money, Hindi and English, copying a voice, feelings by instruction, and a size that fits in 8 GB. The tests here showed a weakness: with a saved voice its feelings are only gentle (see [VOICES.md](VOICES.md#measured-with-the-real-model)).

**Supertonic 3** stays as the light model. It was already in the studio, runs on the processor and leaves the graphics card free.

**Chatterbox Multilingual (Hindi)** is the best alternative if VoxCPM2 does not suit a voice. It is not installed.

## Models that can be used commercially

| | VoxCPM2 | Supertonic 3 | Chatterbox Multilingual, Hindi | Indic Parler-TTS | IndicF5 | svara-tts-v1 | CosyVoice 3 |
|---|---|---|---|---|---|---|---|
| Source | [openbmb/VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) | [Supertone/supertonic-3](https://huggingface.co/Supertone/supertonic-3) | [ResembleAI/Chatterbox-Multilingual-hi](https://huggingface.co/ResembleAI/Chatterbox-Multilingual-hi) | [ai4bharat/indic-parler-tts](https://huggingface.co/ai4bharat/indic-parler-tts) | [ai4bharat/IndicF5](https://huggingface.co/ai4bharat/IndicF5) | [kenpath/svara-tts-v1](https://huggingface.co/kenpath/svara-tts-v1) | [FunAudioLLM/Fun-CosyVoice3-0.5B-2512](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) |
| Version | 2.0.3 | 3, int8 | V3 | 1 | 1 | 1 | 0.5B, 2512 |
| Licence | Apache-2.0 | OpenRAIL-M, with use restrictions | MIT | Apache-2.0, access on request | MIT, access on request | Apache-2.0 | Apache-2.0 |
| Hindi | Yes | Yes | Yes, tuned for it | Yes | Yes | Yes | **No** |
| English | Yes | Yes | This version is for Hindi only. The general one also speaks English | Yes | Not stated | Indian English | Yes |
| Copies a voice | Yes, without training | No | Yes, without training | No, named voices | Yes, needs the transcript | Named speakers; the page only mentions "zero-shot adaptation paths" | Yes, without training |
| Feelings | By words, in brackets | No | One "exaggeration" value | By description | From the recording only | Tags | By instruction |
| Strength of a feeling | By words | No | 0 to 1 | By words | No | No | Not stated |
| Whisper, shout, cry, laugh | Asked for by words. `[laughing]` and `[sigh]` are tags | No | Not stated | Not stated | Not stated | Not stated | Not stated |
| Reference recording | 5 seconds or more | – | Not stated | – | A recording and its text | Not stated | Not stated |
| Several speakers | One at a time; the studio joins lines | Same | Same | Same | Same | Same | Same |
| Long texts | In parts | In parts | In parts | In parts | In parts | In parts | In parts |
| Download | 2B, 5 GB | 145 MB | 0.5B, 4.3 GB repository | 3.8 GB | 1.4 GB | 3B, 13.2 GB repository | 0.5B, 9.7 GB repository |
| Video memory | About 8 GB on the model page. Measured here: see [GPU.md](GPU.md#voxcpm2-measured) | None | Not stated | Not stated | Not stated | Not stated | Not stated |
| Model page last changed | November 2026 | May 2026 | June 2026 | October 2026 | October 2026 | October 2025 | February 2026 |
| Work to add | Done | Done | Medium: its own Python packages | Medium, needs an account | Medium, needs an account | High: needs a second decoder | – |

Notes:

- **Natural sound and Indian accents** are not scored here. No listening test with people was made, and numbers from the makers cannot be compared with each other.
- Chatterbox puts an inaudible watermark in its sound.
- For VoxCPM2 the makers forbid copying a person to deceive others, and ask that AI speech is labelled.

## Models ruled out

| Model | Why |
|---|---|
| [Fish S2 Pro](https://huggingface.co/fishaudio/s2-pro) | Good match on paper (Hindi, many feeling tags), but its research licence does not allow commercial use, and it is an 11 GB download that does not fit this card |
| [OmniVoice](https://huggingface.co/k2-fsa/OmniVoice) | The weights are CC-BY-NC, so not for videos that earn money |
| [F5-TTS](https://huggingface.co/SWivid/F5-TTS) | CC-BY-NC |
| [Voxtral 4B TTS](https://huggingface.co/mistralai/Voxtral-4B-TTS-2603) | CC-BY-NC |
| Maya2 | Its page could not be opened without permission, so nothing about it could be checked |
| Kokoro-82M, Qwen3-TTS | Apache-2.0, but not examined further because VoxCPM2 already met every need |

Smaller number formats (4 or 8 bits) were not used. VoxCPM2 is loaded in bfloat16, the format of its own files.
