//! Draws the field's dots into its slot, behind everything else in the window. The dots change
//! every frame without the view running.
use std::collections::HashMap;

use rune::compose::{DeviceKey, Frame};
use rune::render::EffectSite;
use rune::wgpu;

use crate::GeckoHost;
use crate::field::Dot;
use crate::words;

pub const MARK: u32 = 0x4A44 << 16 | 1;

pub fn is_mark(mark: u32) -> bool {
    mark == MARK
}

struct Gpu {
    key: DeviceKey,
    module: wgpu::ShaderModule,
    layout: wgpu::PipelineLayout,
    pipes: HashMap<wgpu::TextureFormat, wgpu::RenderPipeline>,
    uniform: wgpu::Buffer,
    bind: wgpu::BindGroup,
    dots: Option<wgpu::Buffer>,
    cap: u64,
    count: u32,
    bytes: Vec<u8>,
    /// The drawing that is on the chip now.
    drawn: u64,
}

#[derive(Default)]
pub struct GeckoGpu {
    gpu: Option<Gpu>,
    fresh: bool,
}

impl Gpu {
    fn new(device: &wgpu::Device, key: DeviceKey) -> Gpu {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("field"),
            source: wgpu::ShaderSource::Wgsl(format!("{}\n{}", rune::render::CLIP_WGSL, include_str!("dots.wgsl")).into()),
        });
        let slot = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("field"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                count: None,
            }],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("field"), bind_group_layouts: &[Some(&slot)], immediate_size: 0 });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor { label: Some("field"), size: 64, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("field"), layout: &slot, entries: &[wgpu::BindGroupEntry { binding: 0, resource: uniform.as_entire_binding() }] });
        Gpu { key, module, layout, pipes: HashMap::new(), uniform, bind, dots: None, cap: 0, count: 0, bytes: Vec::new(), drawn: 0 }
    }

    fn upload(&mut self, device: &wgpu::Device, dots: &[Dot], write: impl FnOnce(&wgpu::Buffer, &[u8])) {
        self.count = dots.len() as u32;
        self.bytes.clear();
        for d in dots {
            for v in d {
                self.bytes.extend_from_slice(&v.to_le_bytes());
            }
        }
        let len = self.bytes.len() as u64;
        if len == 0 {
            return;
        }
        if self.cap < len || self.dots.is_none() {
            self.cap = len.next_power_of_two();
            self.dots = Some(device.create_buffer(&wgpu::BufferDescriptor { label: Some("field dots"), size: self.cap, usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false }));
        }
        if let Some(b) = &self.dots {
            write(b, &self.bytes);
        }
    }

    fn pipe(&mut self, device: &wgpu::Device, format: wgpu::TextureFormat) -> &wgpu::RenderPipeline {
        let (module, layout) = (&self.module, &self.layout);
        self.pipes.entry(format).or_insert_with(|| {
            let attrs = wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4];
            let buffers = [Some(wgpu::VertexBufferLayout { array_stride: size_of::<Dot>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &attrs })];
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("field"),
                layout: Some(layout),
                vertex: wgpu::VertexState { module, entry_point: Some("dots_vs"), compilation_options: Default::default(), buffers: &buffers },
                fragment: Some(wgpu::FragmentState {
                    module,
                    entry_point: Some("dots_fs"),
                    compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })],
                }),
                primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleStrip, ..Default::default() },
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            })
        })
    }
}

impl GeckoGpu {
    /// Whether it drew the last frame.
    pub fn draws_own(&self) -> bool {
        self.gpu.is_some()
    }

    pub fn animating(&self) -> bool {
        crate::moving()
    }

    /// Whether what [`Self::draw`] paints differs from the frame before.
    pub fn changed(&self) -> bool {
        self.fresh
    }

    /// Notes where things are and uploads this frame's dots. False when the field isn't on screen; nothing is held then.
    pub fn prepare<H: GeckoHost + 'static>(&mut self, f: &mut Frame<'_, H>) -> bool {
        if !f.effect_slots().any(|s| is_mark(s.mark)) {
            self.gpu = None;
            return false;
        }
        let key = f.device_key();
        self.fresh = false;
        if self.gpu.as_ref().is_none_or(|g| g.key != key) {
            self.gpu = Some(Gpu::new(f.device, key));
            self.fresh = true;
        }
        let Some(gpu) = self.gpu.as_mut() else { return false };
        let g = f.rt.state.gecko();
        let core = f.rt.core();
        let scrolled = |n: u16| core.spatial_nodes().get(n as usize).map(|n| (n.offset, n.clip));
        g.look(f.rt.pointer().map(|(x, y)| [x, y]), words::letters(&core.instances, scrolled, core.env.scale), |k| core.anchor_rect(k));
        // The first frame says where things are, the next one can use it.
        if g.nudged.get() {
            crate::MOVING.with(|m| m.set(true));
        }
        let queue = f.queue;
        if self.fresh || gpu.drawn != g.field.drawn {
            gpu.drawn = g.field.drawn;
            self.fresh = true;
            gpu.upload(f.device, &g.field.out, |b, bytes| queue.write_buffer(b, 0, bytes));
        }
        true
    }

    pub fn draw(&mut self, pass: &mut wgpu::RenderPass<'_>, site: &EffectSite<'_>, queue: &wgpu::Queue, device: &wgpu::Device) {
        let Some(gpu) = self.gpu.as_mut() else { return };
        let i = site.instance;
        let mut u = [0u8; 64];
        let scale = site.scale;
        let words: [f32; 4] = [site.origin[0], site.origin[1], site.size[0] as f32, site.size[1] as f32];
        let flags = [if site.srgb_blend { 1.0 } else { 0.0 }, scale, i.rect[0], i.rect[1]];
        for (n, v) in words.iter().chain(&i.clip).enumerate() {
            u[n * 4..n * 4 + 4].copy_from_slice(&v.to_le_bytes());
        }
        for (n, v) in i.fade.iter().enumerate() {
            u[32 + n * 4..36 + n * 4].copy_from_slice(&v.to_le_bytes());
        }
        for (n, v) in flags.iter().enumerate() {
            u[48 + n * 4..52 + n * 4].copy_from_slice(&v.to_le_bytes());
        }
        queue.write_buffer(&gpu.uniform, 0, &u);
        let count = gpu.count;
        let Some(dots) = gpu.dots.clone() else { return };
        let bind = gpu.bind.clone();
        pass.set_pipeline(gpu.pipe(device, site.format));
        pass.set_bind_group(0, &bind, &[]);
        pass.set_vertex_buffer(0, dots.slice(..));
        pass.draw(0..4, 0..count);
    }
}
