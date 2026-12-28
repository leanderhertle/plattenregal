fn main() {
    println!("cargo:rerun-if-changed=symbol.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = winresource::WindowsResource::new();
        r.set_icon_with_id("symbol.ico", "1");
        r.set("FileDescription", "Flaschengeist");
        r.set("ProductName", "Flaschengeist");
        r.compile().unwrap();
    }
}
