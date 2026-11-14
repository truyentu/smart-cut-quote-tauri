# Local ODA File Converter runtime

The current DWG-to-DXF adapter resolves `ODAFileConverter.exe` from this directory, an installed converter, the `ODA_FILE_CONVERTER` environment variable, or an explicit request path. See `src/commands/dwg_converter.rs` for resolution order.

Converter executables, DLLs, plugins and fonts are local dependencies and are not included in Git. Install an appropriate ODA File Converter distribution and configure its path, or populate this directory from a distribution you are entitled to use. Preserve the distribution's required directory structure and notices. Review its terms before bundling or redistributing it with a release.

This existing conversion adapter is separate from the proposed native DWG reader/writer for the mini CAD. The native backend has not been implemented yet.
