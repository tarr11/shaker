//! Native reference for a downloaded playground scene.
use shaker_web::Instrument;
fn main() {
    let mut args = std::env::args().skip(1);
    let mut read = || {
        std::fs::read(
            args.next()
                .expect("usage: shaker-web model.json scene.json out.wav"),
        )
        .unwrap()
    };
    let mut model = Instrument::load(&read()).expect("invalid model");
    let wav = model
        .play(&read())
        .expect("invalid scene or model mismatch");
    std::fs::write(args.next().expect("missing output file"), wav).unwrap();
}
