# Third-party assets

The scripts in `tools/` write the effects as WAV; the game carries them as FLAC, identical to the sample and half the size: `afconvert -f flac -d flac barks.wav barks.flac` on a Mac, or `ffmpeg -i barks.wav barks.flac`.

`barks.flac`: ten barks trimmed and cleaned by `tools/barks.py`, from [“Happy dog barking while playing with vibrating ball (gravel garden)”](https://freesound.org/s/844670/) by Ñado on Freesound, licensed CC0. No attribution required.

An untouched excerpt is in `listen/original.wav`, used only by `/sound.html`. To change the voice, replace `barks.flac` with another recording (WAV or FLAC) holding one or more barks separated by silence: the game finds them on its own.

`grass.flac`: six passes through grass, trimmed and softened by `tools/grass.py`, from [“Foley_Movement_High_Grass_Mono”](https://freesound.org/s/559082/) by Nox_Sound on Freesound, licensed CC0. No attribution required.

`dog-rig.glb`: the podenco and her packmate, from [“Pharaoh Hound Dog no stand”](https://sketchfab.com/3d-models/pharaoh-hound-dog-no-stand-503683ba48a8455591879c6d82fc5a2c) by Avatarium 3D, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). **Attribution required**: it is given in the game under Settings › Credits. Changes: skeleton, animations, proportions, colour, mesh simplification, whiskers removed, and (by `tools/slim_dog.py`) a half-size texture and lower-precision vertex and animation data.

`logo.svg`: lettering drawn from scratch, without any font. The dog's silhouette comes from `dog-rig.glb`, so the same attribution covers it.

`voice/`: the hunter's voice is synthetic and does not imitate any real person. English: [Qwen3-TTS VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) (Apache 2.0). Spanish from Spain: [Chatterbox Multilingual es-ES](https://huggingface.co/ResembleAI/Chatterbox-Multilingual-es-es) (MIT), cloning that same voice. Neither requires attribution in the game.

Music and effects from Freesound, all CC0: no attribution required. They are prepared by `tools/sounds.py` and `tools/music.py`.

| File | Original | Author |
|---|---|---|
| `music/cover-1.mp3` | [Spanish guitar for middle east people](https://freesound.org/s/847641/) | yunclas |
| `music/win-1.mp3` | [buleria_guitar](https://freesound.org/s/450206/) | miguelgc96 |
| `music/win-2.mp3` | [remate_soleá](https://freesound.org/s/447805/) | miguelgc96 |
| `music/lose-1.mp3` | [Spanish Lick II, Acoustic](https://freesound.org/s/44367/) | debudding |
| `music/trail-2.mp3` | [chill-harmonics-04](https://freesound.org/s/175200/) | MinigunFiend |
| `music/scrubland-base.mp3` | [bendir](https://freesound.org/s/698800/) and [guitar chord](https://freesound.org/s/181425/) | hadescolossus and SeryLis |
| `music/a-*.mp3` | the same recordings as `scrubland-*.mp3`, arranged differently | the same authors |
| `music/scrubland-low.mp3` | [low cajón hits](https://freesound.org/s/698801/) | hadescolossus |
| `music/scrubland-cajon.mp3` | [cajón](https://freesound.org/s/698804/) and [handclaps](https://freesound.org/s/450207/) | hadescolossus and miguelgc96 |
| `sniffing.flac` | [Dog Sniffing](https://freesound.org/s/118965/) | esperri |
| `boots.flac` | [Hiking Boot Footsteps on Grass](https://freesound.org/s/521587/) | Fission9 |
| `tap.flac` | [UI Click Wooden](https://freesound.org/s/878238/) | Qvantor |

`music/cover-2.mp3` and `music/trail-1.mp3`: “Laid Back Guitars” and “Sardana” by Kevin MacLeod ([incompetech.com](https://incompetech.com/)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). **Attribution required**: it is given in the game under Settings › Credits. Changes: trimmed, volume adjusted and looped.

`music/buleria.mp3`, `music/lose-2.mp3` and `music/cover-3.mp3` to `cover-6.mp3`: generated locally for the game with [ACE-Step 1.5 XL SFT](https://huggingface.co/ACE-Music/acestep-v15-xl-sft-diffusers) (MIT), without asking it to imitate anyone. Its model card allows commercial use of the output. No attribution required.
