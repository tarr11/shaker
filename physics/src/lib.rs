//! Soundlab physics core: vibration modes of objects, contact, radiation, rendering to audio.
#[cfg(feature = "studio")]
mod cavity;
#[cfg(feature = "studio")]
pub mod eigen;
pub mod material;
#[cfg(feature = "studio")]
pub mod obj;
pub mod render;
#[cfg(feature = "studio")]
pub mod solid;
#[cfg(feature = "studio")]
pub mod surface;
#[cfg(feature = "studio")]
pub mod voxel;
#[cfg(feature = "studio")]
pub mod studio;
pub mod room;
#[cfg(feature = "studio")]
pub mod friction;
#[cfg(feature = "studio")]
pub mod measure;
#[cfg(feature = "studio")]
pub mod shell;
#[cfg(feature = "studio")]
pub mod water;
