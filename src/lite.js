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
//   1 = plated metal: panel seams, slight tint per plate, wear; 2 = hide: mottled skin, darker belly.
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
    vec2 cell = vec2( su.x / 0.62, su.y / 0.44 );
    cell.x += 0.5 * mod( floor( cell.y ), 2.0 ) + 0.27; cell.y += 0.31;
    vec2 e = min( fract( cell ), 1.0 - fract( cell ) ) * vec2( 0.62, 0.44 );
    float w = max( fwidth( su.x ), fwidth( su.y ) ), d = min( e.x, e.y );
    float seam = ( 1.0 - smoothstep( 0.007, 0.012 + w, d ) ) * ( 1.0 - smoothstep( 0.012, 0.045, w ) );
    float wear = sNoise( su * 5.0 ) * 0.6 + sNoise( su * 19.0 ) * 0.4;
    diffuseColor.rgb *= ( 0.94 + 0.12 * sHash( floor( cell ) ) ) * ( 0.9 + 0.17 * wear ) * ( 1.0 - 0.42 * seam );
    diffuseColor.rgb += smoothstep( 0.78, 0.9, wear ) * 0.05;
  #else
    float m = sNoise( su * 4.0 ) * 0.65 + sNoise( su * 13.0 ) * 0.35;
    diffuseColor.rgb *= mix( 0.62, 1.22, smoothstep( 0.25, 0.7, m ) );
  #endif
  diffuseColor.rgb *= 0.84 + 0.16 * sn.y;
}
#endif`)
  .replace('#include <opaque_fragment>', `#ifdef SURF
{
  float rim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 );
  outgoingLight += rim * 0.75 * ( reflectedLight.indirectDiffuse + ambientLightColor * 0.09 );
}
#endif
#include <opaque_fragment>`);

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
