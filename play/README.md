# Where does the arrow of time survive? (exploration)

One mobile WebGPU page, no registered claims. A wall splits space into a
system (to its right) and an environment, drawn dimmed and hatched and left
out of every sum. A row of observers moving at the observer speed records the
gas; a "now" is one of their clock readings, drawn as a tilted line. The curve
is the system's information on successive nows. The two sliders are
independent: with a wall at light speed or faster the curve never rises for
any observer; slower than light it can. The statement is about all states and
walls that things can cross; a reflecting wall, for example, never leaks.

Independent Poisson particles on a 2048-site ring move one site per step,
reversing independently with probability `a`: a phenomenological rate for
scattering off a background at rest, independent of density, not conserving
momentum, not derived from collisions. Link intensities have background
1; initial deviations in both directions are two `4 cos²(π(x−xc)/24)` bumps,
half-width 12, centred at `c−20` and `c+40`. Incoming deviations mix with
weights `1−a,a`. Information per link is `(1+d)ln(1+d)−d`.
The GPU evolves 768 steps in f32 for the picture; the curve uses an
independent f64 evolution and is hidden with an error if the two disagree
(field beyond 1e-5, or the selected curve beyond 1e-3).
No individual trajectories are sampled; these are ensemble observables.

The picture shows `|x−c|≤200`, `0≤t≤400`, on a logarithmic colour scale.
A now at level `s` is crossed by the links along which `t−u(x−c)` passes `s`,
for `ceil(52|u|)+1 ≤ s ≤ min(400, floor(767(1−|u|)−52|u|))`. A link counts
when it starts inside `c+floor(vt) ≤ x ≤ c+900−t`: the right end retreats at
light speed, so nothing enters there. For `u > 0` the late nows reach it (from
level 188 at `u = .5`) and the rest of the outgoing pulse leaves through it:
at `u = v = .5` this lowers the curve by at most 0.04 at the default `a` and
by up to 3.1 at `a = 1/256`; rise counts are unaffected.
Support obeys `52+768<1024`: no wrapping, only complete nows.
The gas has a preferred rest frame and is not Lorentz invariant.
Lean proves the vertex inequality, the retreating-interval law for observers
at rest and a fixed-wall leak for the intensity recursion; the Poisson
reading, tilted nows and their combination with a wall are outside Lean.

URL: `u` (observer speed, default .5, clamped to ±.75), `v` (wall speed,
default .5, clamped to 0…1.5), `a` (default `1/64`, fractions accepted;
values outside the checked range `1/256 ≤ a ≤ 1/2` fall back to the default).
Play moves the gold now and the curve's dot. The dotted line is the path of
the observer who starts at the wall.

Run `node play/check.ts` or `npm run check:gpu` (hardware adapter only). It
checks the f64 references, including moving observers with a wall against an
independent numpy computation; agreement with the GPU and zero rises behind
sealed walls at all 961 slider settings and both ends of the range of `a`;
the unprepared null; and that the page fits 390×844 and 360×740 without
scrolling. `window.probe()` and `window.probeCurve(u, v)` expose the numbers.
