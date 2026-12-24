fn main() {
    embuild::espidf::sysenv::output();
    let time = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap();
    println!("cargo:rustc-env=BUILD_EPOCH={}", time.as_secs());
}
