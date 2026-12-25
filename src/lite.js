// Lite shading for phones: every MeshStandardMaterial keeps its colours, metalness and roughness,
// but is lit by a cheap Lambert + Blinn highlight instead of full PBR with image-based lighting.
// On a phone the per-pixel PBR lighting (environment map, GGX, two point lights) was what forced the
// automatic quality down to a blocky resolution; lite shading costs about as much at ×2 resolution
// as PBR did at ×1.
//
//   setLite(true) before the first render (or later + materials recompile via markDirty(scene)).
//   liteKey() goes into custom program cache keys (world.js wind) so programs rebuild on toggle.
import * as THREE from 'three';

// MeshStandardMaterial is compiled from ShaderLib.physical; ShaderLib.standard is not used by the renderer.
const std = THREE.ShaderLib.physical;

// Surface detail for models (material.defines.SURF, see shapes.js), in both shading modes:
//   1 = painted metal: faded paint, rain streaks, chips, dust near the ground; 2 = hide: mottled skin;
//   3 = masonry; 4 = bark and rock; 5 = cliffs and big landmarks, with strata.
// Drawn from the object-space position, so it needs no UVs or textures and survives mesh merging.
// Everything with SURF also gets a sky-coloured rim, which lifts models off the ground they stand on.
std.vertexShader = std.vertexShader
  .replace('#include <common>', '#include <common>\n#ifdef SURF\nvarying vec3 vSurf;\n#endif')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef SURF\nvSurf = position;\n#endif');
std.fragmentShader = std.fragmentShader
  .replace('#include <common>', `#include <common>
#ifdef SURF
varying vec3 vSurf;
float sHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float sNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sHash( i ), sHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( sHash( i + vec2( 0.0, 1.0 ) ), sHash( i + 1.0 ), f.x ), f.y ); }
#endif`)
  .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef SURF
{
  vec3 sn = normalize( cross( dFdx( vSurf ), dFdy( vSurf ) ) ), sa = abs( sn );
  vec2 su = sa.y > sa.x && sa.y > sa.z ? vSurf.xz : sa.x > sa.z ? vSurf.zy : vSurf.xy;
  #if SURF == 1
    float w = max( fwidth( su.x ), fwidth( su.y ) );
    float big = sNoise( su * 1.7 + 3.1 ), mid = w < 0.08 ? sNoise( su * 6.5 ) : 0.5;
    float streak = 0.5;
    if ( w < 0.08 && sa.y < 0.75 ) streak = sNoise( vec2( su.x * 13.0, su.y * 1.6 ) );
    float fine = 0.5;                                    // only close up
    if ( w < 0.05 ) fine = mix( sNoise( su * 34.0 ), 0.5, smoothstep( 0.01, 0.05, w ) );
    float grime = smoothstep( 0.42, 0.85, big * 0.55 + mid * 0.45 ) * 0.4 + smoothstep( 0.55, 0.95, streak ) * 0.26;
    float chip = smoothstep( 0.70, 0.76, mid * 0.6 + fine * 0.4 );
    vec3 base = diffuseColor.rgb;
    base = mix( base, vec3( dot( base, vec3( 0.3, 0.6, 0.1 ) ) ), 0.04 + 0.14 * big ) * ( 0.88 + 0.2 * fine );
    base = mix( base, base * vec3( 0.42, 0.36, 0.30 ), grime );
    base = mix( base, vec3( 0.17, 0.155, 0.14 ), chip * 0.7 );
    float dust = smoothstep( 0.75, 0.0, vSurf.y ) * ( 0.3 + 0.4 * mid ) + max( sn.y, 0.0 ) * 0.10;
    diffuseColor.rgb = mix( base, vec3( 0.30, 0.25, 0.18 ), dust * 0.42 );
  #elif SURF == 3
    vec2 cell = vec2( su.x / 0.5, su.y / 0.3 );
    cell.x += 0.5 * mod( floor( cell.y ), 2.0 ) + 0.4 * sHash( vec2( floor( cell.y ), 3.0 ) );
    vec2 e = min( fract( cell ), 1.0 - fract( cell ) ) * vec2( 0.5, 0.3 );
    float w = max( fwidth( su.x ), fwidth( su.y ) ), n = sNoise( su * 9.0 );
    float seam = ( 1.0 - smoothstep( 0.008, 0.02 + w, min( e.x, e.y ) + n * 0.012 ) ) * ( 1.0 - smoothstep( 0.02, 0.08, w ) );
    diffuseColor.rgb *= ( 0.8 + 0.3 * sHash( floor( cell ) ) ) * ( 0.78 + 0.34 * n ) * ( 1.0 - 0.4 * seam ) * ( 0.8 + 0.3 * sNoise( su * 0.9 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.10, 0.11, 0.06 ), smoothstep( 1.4, 0.0, vSurf.y ) * 0.4 * n );
  #elif SURF == 5
    float n = sNoise( su * 0.45 ) * 0.5 + sNoise( su * 1.7 ) * 0.3 + sNoise( su * 6.0 ) * 0.2;
    float layer = sNoise( vec2( vSurf.y * 1.5 + n * 1.2, 7.0 ) );
    diffuseColor.rgb *= ( 0.68 + 0.36 * n ) * mix( 1.0, 0.72 + 0.5 * layer, 1.0 - smoothstep( 0.5, 0.9, sa.y ) );
  #elif SURF == 4
    float m = sNoise( su * 5.0 ) * 0.5 + sNoise( su * vec2( 21.0, 13.0 ) ) * 0.5;
    diffuseColor.rgb *= mix( 0.55, 1.25, smoothstep( 0.15, 0.8, m ) );
  #else
    float m = sNoise( su * 4.0 ) * 0.65 + sNoise( su * 13.0 ) * 0.35;
    diffuseColor.rgb *= mix( 0.55, 1.12, smoothstep( 0.2, 0.75, m ) );
    diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), diffuseColor.rgb, 0.8 );
  #endif
  diffuseColor.rgb *= 0.84 + 0.16 * sn.y;
}
#endif`)
  .replace('#include <opaque_fragment>', `#ifdef SURF
{
  float rim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 );
  outgoingLight += rim * 0.45 * ( reflectedLight.indirectDiffuse + ambientLightColor * 0.09 );
}
#endif
#include <opaque_fragment>`);

// Film-like grade for the whole picture: softer colours, warm lights and cooler shadows.
THREE.ShaderChunk.tonemapping_fragment = `#if defined( TONE_MAPPING )
  gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
  { float gl = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    gl_FragColor.rgb = mix( vec3( gl ), gl_FragColor.rgb, 0.92 ) * mix( vec3( 0.95, 0.99, 1.07 ), vec3( 1.03, 1.0, 0.95 ), smoothstep( 0.02, 0.4, gl ) ); }
#endif`;

// clones keep their defines (three resets them for the standard material)
const stdCopy = THREE.MeshStandardMaterial.prototype.copy;
THREE.MeshStandardMaterial.prototype.copy = function (m) { stdCopy.call(this, m); this.defines = { ...m.defines }; return this; };

const PBR = std.fragmentShader;

const PARS = `
struct LiteMaterial { vec3 diffuseColor; vec3 specularColor; float shininess; };
void RE_Direct_Lite( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LiteMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  vec3 irradiance = dotNL * directLight.color;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
  vec3 h = normalize( directLight.direction + geometryViewDir );
  float s = pow( saturate( dot( geometryNormal, h ) ), material.shininess );
  reflectedLight.directSpecular += irradiance * material.specularColor * ( s * ( material.shininess + 8.0 ) * 0.04 );
}
void RE_IndirectDiffuse_Lite( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LiteMaterial material, inout ReflectedLight reflectedLight ) {
  // stands in for the sky the PBR materials reflected: brighter fill, and metals pick up a sheen of it
  reflectedLight.indirectDiffuse += irradiance * ( BRDF_Lambert( material.diffuseColor ) * 1.12 + material.specularColor * 0.13 );
}
#define RE_Direct RE_Direct_Lite
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lite
`;

// Metals have no environment to reflect here, so they keep part of their base colour as diffuse
// and the rest goes into a tinted highlight; rough surfaces get a wide, faint one.
const SETUP = `
LiteMaterial material;
material.diffuseColor = diffuseColor.rgb * ( 1.0 - metalnessFactor * 0.3 );
material.specularColor = mix( vec3( 0.06 ), diffuseColor.rgb * 0.9 + 0.1, metalnessFactor );
material.shininess = mix( 4.0, 90.0, pow( 1.0 - clamp( roughnessFactor, 0.0, 1.0 ), 2.0 ) );
`;

const LITE = PBR
  .replace('#include <lights_physical_pars_fragment>', PARS)
  .replace('#include <lights_physical_fragment>', SETUP);

let on = false;
export const isLite = () => on;
export const liteKey = () => (on ? 'L' : '');

// built-in materials share one program per parameter set; the prototype key makes lite and PBR programs distinct
THREE.MeshStandardMaterial.prototype.customProgramCacheKey = function () { return liteKey(); };

export function setLite(v) {
  v = !!v && LITE !== PBR;
  if (v === on) return false;
  on = v;
  std.fragmentShader = on ? LITE : PBR;
  return true;
}

/** Recompile every material under root (after setLite changed). */
export function markDirty(root) {
  root?.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
  });
}
