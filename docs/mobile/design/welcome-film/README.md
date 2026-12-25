# Welcome film: reference

The approved motion design for the mobile app's first screen, made in a separate design session
(2026-10-29) as a film. These files are the reference for numbers and timing; they are not shipped.
The app's implementation is `apps/mobile/app/src/ui/screens/Welcome.tsx`.

| File                                    | What                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `scene-welcome.js.txt`                  | The timeline and every motion as a pure function of `t` (seconds), on a 430-wide screen |
| `ruvee.css.txt`                         | Layout, sizes and the light and dark tokens it uses (the app's `theme.ts`)              |
| `settled-light.png`, `settled-dark.png` | The settled frame at 7 s                                                                |
| `frame-t*.png`                          | Frames at 0.8, 1.7, 2.1, 3 and 3.9 s (light)                                            |

The list rows, ciphertext and server host are fictional illustration (owner decision 2026-10-29):
before setup the phone holds no vault, and nothing on this screen is stored.
