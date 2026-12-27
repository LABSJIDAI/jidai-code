// The field's dots, each a circle with a soft edge, in device pixels. Prepended: `rune::render::CLIP_WGSL`.

struct Slot {
    // x, y: the pass's window origin in device px; z, w: the pass's size.
    frame: vec4<f32>,
    clip: vec4<f32>,
    fade: vec4<u32>,
    // x: 1 when the pass blends sRGB-encoded values; y: device px a point; z, w: the slot's origin.
    flags: vec4<f32>,
};

@group(0) @binding(0) var<uniform> slot: Slot;

fn to_linear(c: vec3<f32>) -> vec3<f32> {
    return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

struct Out {
    @builtin(position) pos: vec4<f32>,
    @location(0) at: vec2<f32>,
    @location(1) @interpolate(flat) r: f32,
    @location(2) @interpolate(flat) color: vec4<f32>,
};

@vertex
fn dots_vs(@builtin(vertex_index) vi: u32, @location(0) dot: vec4<f32>, @location(1) color: vec4<f32>) -> Out {
    let corner = vec2<f32>(f32(vi & 1u), f32((vi >> 1u) & 1u)) * 2.0 - 1.0;
    let r = dot.z * slot.flags.y;
    let at = corner * (r + 1.0);
    let q = dot.xy * slot.flags.y + slot.flags.zw + at - slot.frame.xy;
    var o: Out;
    o.pos = vec4<f32>(q.x / slot.frame.z * 2.0 - 1.0, 1.0 - q.y / slot.frame.w * 2.0, 0.0, 1.0);
    o.at = at;
    o.r = r;
    o.color = color;
    return o;
}

@fragment
fn dots_fs(i: Out) -> @location(0) vec4<f32> {
    let a = i.color.a * clamp(i.r - length(i.at) + 0.5, 0.0, 1.0) * clip_alpha(i.pos.xy + slot.frame.xy, slot.clip, slot.fade);
    let c = select(to_linear(i.color.rgb), i.color.rgb, slot.flags.x > 0.5);
    return vec4<f32>(c * a, a);
}
