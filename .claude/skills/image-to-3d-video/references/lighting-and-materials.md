# Lighting and materials

Set `lighting.type` for a scene; a shot can override it with `lighting`.

| Preset | Use |
|---|---|
| `day` | clear, neutral |
| `golden-hour` | warm, the default for forests and meadows |
| `sunset` | stronger orange, long shadows |
| `night` | blue moonlight, stars |
| `magic` | violet and pink with cyan edge light, floating lights, more glow |
| `interior` | soft and warm, no sky mood |

A preset (`LOOKS` in `movie/engine/LightingManager.ts`) sets sun, fill, rim light, sky, fog, exposure, bloom and saturation. The rim light stays behind the subject as seen from the camera.

- **Colours in a design are material colours in neutral light.** Do not paint the mood into them; the preset adds it.
- Contrast between character and set matters most: an orange fox in front of orange leaves disappears. Change `foliage` or `clothes`.
- Materials are physically based. The kit uses vertex colours or plain materials with high roughness; generated models bring textures.
- Water is animated when its mesh or material is named `water`. Its colour comes from the scene's `environment.colors.water`.
- `shadows: false` renders faster and looks flat. Use it for tests only.
- One change of light in a scene is a story event. Do not change it between cuts without a reason.
