# Character rigging

`rig.py` keeps a usable skeleton that is already in the file and recognises common names (Mixamo and similar). Otherwise it builds this one:

```
hips → spine → chest → neck → head → ear_L/R
chest → upper_arm → lower_arm → hand   (_L, _R)
hips → upper_leg → lower_leg → foot    (_L, _R)      hips → tail
```

- **Joint positions** come from `landmarks` (glTF metres). The model kit supplies them. For generated models they are estimated from the shape, and the result says `estimated`.
- **Weights** are based on distance, limb by limb, with at most four bones per vertex. The report counts unweighted vertices; it must be 0.
- **Kinds:** `biped` for figures that stand on two legs, `bird` for birds. Four-legged walking is not supported; animals stand upright in this studio.

## When it goes wrong
| Seen | Do |
|---|---|
| Arms pull the body along | the picture was not an A-pose, or arms and body are one piece: make a new picture |
| Knees or elbows in the wrong place | pass `landmarks`, or rig the model elsewhere and import it with its skeleton |
| `estimated` joints on an unusual body | look at the `walk` preview before approving |

A model rigged elsewhere works when it is a GLB with one skeleton, skin weights and a standing rest pose.
Check: `python3 scripts/validate-glb.py hero.glb --require-rig --clips idle,walk`.
