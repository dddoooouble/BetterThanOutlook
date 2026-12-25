import pathlib,struct,sys
def block(tag,data):
    return tag.encode()+struct.pack(">I",len(data)+8)+data
sizes={"icp4":16,"icp5":32,"ic07":128,"ic08":256,"ic09":512}
icons=b"".join(block(tag,pathlib.Path(f"target/icon.iconset/icon_{n}x{n}.png").read_bytes()) for tag,n in sizes.items())
pathlib.Path(sys.argv[1]).write_bytes(block("icns",icons))
