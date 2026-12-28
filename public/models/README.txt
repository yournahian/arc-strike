Put your 3D character models (.glb or .gltf) in this folder!

Default character slots configured in src/lib/charactersRegistry.ts:
- soldier.glb      -> Vanguard (CT-01)
- character2.glb   -> Specter (RECON-07)
- character3.glb   -> Viper (BREACH-04)
- character4.glb   -> Phantom (ARC-09)

Supported formats:
- .glb (recommended, single-file binary glTF — Draco compression supported!)
- Mixamo, ReadyPlayerMe, Blender, or Sketchfab characters all work.
- Models are automatically scaled to 1.8m height and placed cleanly on the hangar floor.
- Embedded Idle animations play automatically if present.
