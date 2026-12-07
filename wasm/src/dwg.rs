use acadrust::entities::EntityType;
use acadrust::objects::ObjectType;
use acadrust::{CadDocument, DwgReader, DxfReader, DxfVersion, DxfWriter};
use std::io::{Cursor, Write};
use wasm_bindgen::prelude::*;

const MAX_DWG_BYTES: usize = 50 * 1024 * 1024;
const MAX_CONVERTED_DXF_BYTES: usize = 100 * 1024 * 1024;
const MAX_EXPLODED_ENTITIES: usize = 50_000;
const MAX_INSERT_EXPLODE_PASSES: usize = 4;

struct BoundedVecWriter {
    buf: Vec<u8>,
    max_bytes: usize,
}

impl BoundedVecWriter {
    fn with_limit(capacity: usize, max_bytes: usize) -> Self {
        Self {
            buf: Vec::with_capacity(capacity.min(max_bytes)),
            max_bytes,
        }
    }
}

impl Write for BoundedVecWriter {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        if self.buf.len().saturating_add(data.len()) > self.max_bytes {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!(
                    "Converted DXF exceeded maximum allowed size ({} MB)",
                    self.max_bytes / (1024 * 1024)
                ),
            ));
        }
        self.buf.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn map_dxf_version(target: &str) -> DxfVersion {
    match target.trim().to_ascii_uppercase().as_str() {
        "ACAD12" => DxfVersion::AC1009,
        "ACAD14" | "ACAD2000" | "ACAD2004" | "ACAD2007" => DxfVersion::AC1021,
        "ACAD2010" => DxfVersion::AC1024,
        "ACAD2013" => DxfVersion::AC1027,
        _ => DxfVersion::AC1032,
    }
}

const MAX_MINSERT_CELLS: usize = 2048;

fn attribute_to_standalone_text(
    attr: &acadrust::entities::AttributeEntity,
    fallback_layer: &str,
) -> Option<EntityType> {
    if attr.flags.invisible {
        return None;
    }
    let val = attr.value.trim();
    if val.is_empty() {
        return None;
    }

    let tag_upper = attr.tag.trim().to_ascii_uppercase();
    let is_pure_int = val.chars().all(|c| c.is_ascii_digit());
    let is_pure_num = val
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '.' | ','));

    let formatted = if is_pure_int
        && matches!(
            tag_upper.as_str(),
            "SL" | "S/L" | "QTY" | "QUANTITY" | "SOLUONG" | "SO_LUONG" | "PCS"
        ) {
        format!("QTY: {val}")
    } else if is_pure_num
        && matches!(
            tag_upper.as_str(),
            "T" | "THK" | "THICKNESS" | "DODAY" | "DO_DAY" | "DAY"
        ) {
        format!("t={val}mm")
    } else {
        val.to_string()
    };

    let height = if attr.height.is_finite() && attr.height > 0.0 {
        attr.height
    } else {
        2.5
    };
    let mut text = acadrust::entities::Text::with_value(formatted, attr.insertion_point)
        .with_height(height)
        .with_rotation(attr.rotation);
    text.common.layer = if attr.common.layer.trim().is_empty() {
        fallback_layer.to_string()
    } else {
        attr.common.layer.clone()
    };
    if !attr.text_style.trim().is_empty() {
        text.style = attr.text_style.clone();
    }
    Some(EntityType::Text(text))
}

fn explode_model_space_inserts(doc: &mut CadDocument) {
    for _ in 0..MAX_INSERT_EXPLODE_PASSES {
        if doc.entity_count() >= MAX_EXPLODED_ENTITIES {
            break;
        }
        let inserts: Vec<(acadrust::Handle, acadrust::entities::Insert)> = doc
            .model_space_entities()
            .filter_map(|e| match e {
                EntityType::Insert(ins) => Some((ins.common.handle, ins.clone())),
                _ => None,
            })
            .collect();

        if inserts.is_empty() {
            break;
        }

        let mut exploded_any = false;
        for (handle, ins) in inserts {
            let mut expanded_parts: Vec<EntityType> = Vec::new();
            let cols = ins.column_count.max(1) as usize;
            let rows = ins.row_count.max(1) as usize;

            if ins.is_minsert() || cols > 1 || rows > 1 {
                if cols.saturating_mul(rows) > MAX_MINSERT_CELLS {
                    continue;
                }
                let cos_r = ins.rotation.cos();
                let sin_r = ins.rotation.sin();
                let mut overflowed = false;
                for r in 0..rows {
                    for c in 0..cols {
                        let lx = (c as f64) * ins.column_spacing;
                        let ly = (r as f64) * ins.row_spacing;
                        let dx = lx * cos_r - ly * sin_r;
                        let dy = lx * sin_r + ly * cos_r;
                        let pos = acadrust::types::Vector3::new(
                            ins.insert_point.x + dx,
                            ins.insert_point.y + dy,
                            ins.insert_point.z,
                        );
                        let mut cell = acadrust::entities::Insert::new(ins.block_name.clone(), pos)
                            .with_scale(ins.x_scale(), ins.y_scale(), ins.z_scale())
                            .with_rotation(ins.rotation)
                            .with_normal(ins.normal);
                        cell.common.layer = ins.common.layer.clone();
                        let cell_parts = doc.explode_entity(&EntityType::Insert(cell));
                        if doc
                            .entity_count()
                            .saturating_add(expanded_parts.len())
                            .saturating_add(cell_parts.len())
                            > MAX_EXPLODED_ENTITIES
                        {
                            overflowed = true;
                            break;
                        }
                        expanded_parts.extend(cell_parts);
                    }
                    if overflowed {
                        break;
                    }
                }
                if overflowed {
                    break;
                }
            } else {
                expanded_parts = doc.explode_entity(&EntityType::Insert(ins.clone()));
            }

            let attrib_texts: Vec<EntityType> = ins
                .attributes
                .iter()
                .filter_map(|a| attribute_to_standalone_text(a, &ins.common.layer))
                .collect();

            if expanded_parts.is_empty() && attrib_texts.is_empty() {
                continue;
            }
            let total_added = expanded_parts.len().saturating_add(attrib_texts.len());
            if doc.entity_count().saturating_add(total_added) > MAX_EXPLODED_ENTITIES {
                break;
            }

            let _ = doc.remove_entity(handle);
            for part in expanded_parts {
                let _ = doc.add_entity(part);
            }
            for txt in attrib_texts {
                let _ = doc.add_entity(txt);
            }
            exploded_any = true;
        }

        if !exploded_any {
            break;
        }
    }
}

fn sanitize_document_for_dxf_export(doc: &mut CadDocument) {
    doc.objects.retain(|_, obj| {
        !matches!(
            obj,
            ObjectType::Unknown {
                raw_dxf_codes: None,
                ..
            }
        )
    });
}

pub fn convert_dwg_bytes_to_dxf_string(
    bytes: &[u8],
    target_version: &str,
    audit: bool,
) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() > MAX_DWG_BYTES {
        return Err(format!(
            "Kích thước file DWG vượt giới hạn cho phép (1 byte .. {} MB)",
            MAX_DWG_BYTES / (1024 * 1024)
        ));
    }

    let mut doc = match DwgReader::from_stream(Cursor::new(bytes)).read() {
        Ok(mut d) => {
            if audit {
                let _ = d.repair();
            }
            d
        }
        Err(strict_err) => match DwgReader::from_stream(Cursor::new(bytes)).recover() {
            Ok(recovered) => recovered.document,
            Err(_) => match DxfReader::from_reader(Cursor::new(bytes.to_vec()))
                .and_then(|r| r.recover())
            {
                Ok(recovered_dxf) => recovered_dxf.document,
                Err(_) => {
                    return Err(format!("Không đọc được cấu trúc file DWG: {strict_err}"));
                }
            },
        },
    };

    explode_model_space_inserts(&mut doc);
    sanitize_document_for_dxf_export(&mut doc);
    if audit {
        let _ = doc.repair();
    }

    let out_ver = map_dxf_version(target_version);
    let est_cap = (doc.entity_count() + 64).saturating_mul(512);
    let mut writer = BoundedVecWriter::with_limit(est_cap, MAX_CONVERTED_DXF_BYTES);

    DxfWriter::new(&doc)
        .with_version(out_ver)
        .write_to_writer(&mut writer)
        .map_err(|e| format!("Lỗi kết xuất DXF từ DWG: {e}"))?;

    if writer.buf.is_empty() {
        return Err("Kết quả chuyển đổi DWG sang DXF rỗng".to_string());
    }

    String::from_utf8(writer.buf).map_err(|e| format!("Lỗi mã hóa UTF-8 DXF: {e}"))
}

#[wasm_bindgen]
pub fn convert_dwg_to_dxf_wasm(
    dwg_bytes: &[u8],
    target_version: Option<String>,
    audit: Option<bool>,
) -> Result<String, JsValue> {
    let ver = target_version.unwrap_or_else(|| "ACAD2018".to_string());
    let should_audit = audit.unwrap_or(true);
    convert_dwg_bytes_to_dxf_string(dwg_bytes, &ver, should_audit)
        .map_err(|err| JsValue::from_str(&err))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_input() {
        let err = convert_dwg_bytes_to_dxf_string(&[], "ACAD2018", true).unwrap_err();
        assert!(err.contains("vượt giới hạn"));
    }

    #[test]
    fn recovers_misnamed_ascii_dxf_bytes() {
        let sample_dxf = b"0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n11\n100.0\n21\n50.0\n0\nENDSEC\n0\nEOF\n";
        let out = convert_dwg_bytes_to_dxf_string(sample_dxf, "ACAD2018", true)
            .expect("misnamed DXF should recover cleanly");
        assert!(out.contains("ENTITIES"));
        assert!(out.contains("LINE"));
    }

    #[test]
    fn wasm_dwg_explodes_minsert_and_preserves_attributes() {
        use acadrust::entities::{AttributeEntity, Block, BlockEnd, Insert, LwPolyline};
        use acadrust::tables::BlockRecord;
        use acadrust::types::{Vector2, Vector3};
        use acadrust::DwgWriter;

        let mut doc = CadDocument::with_version(DxfVersion::AC1032);
        let mut record = BlockRecord::new("WASM_BLK");
        let rec_h = doc.allocate_handle();
        record.handle = rec_h;
        let blk_h = doc.allocate_handle();
        let end_h = doc.allocate_handle();
        record.block_entity_handle = blk_h;
        record.block_end_handle = end_h;
        doc.block_records.add(record).unwrap();

        let mut blk = Block::new("WASM_BLK", Vector3::ZERO);
        blk.common.handle = blk_h;
        blk.common.owner_handle = rec_h;
        doc.add_entity(EntityType::Block(blk)).unwrap();

        let mut poly = LwPolyline::from_points(vec![
            Vector2::new(0.0, 0.0),
            Vector2::new(80.0, 0.0),
            Vector2::new(80.0, 50.0),
            Vector2::new(0.0, 50.0),
        ]);
        poly.is_closed = true;
        poly.common.owner_handle = rec_h;
        let poly_h = doc.add_entity(EntityType::LwPolyline(poly)).unwrap();
        doc.block_records
            .get_mut("WASM_BLK")
            .unwrap()
            .entity_handles
            .push(poly_h);

        let mut blk_end = BlockEnd::new();
        blk_end.common.handle = end_h;
        blk_end.common.owner_handle = rec_h;
        doc.add_entity(EntityType::BlockEnd(blk_end)).unwrap();

        let mut single_ins = Insert::new("WASM_BLK", Vector3::ZERO);
        let mut attr = AttributeEntity::new("SL".to_string(), "12".to_string());
        attr.insertion_point = Vector3::new(10.0, 10.0, 0.0);
        single_ins.attributes.push(attr);
        doc.add_entity(EntityType::Insert(single_ins)).unwrap();

        let minsert =
            Insert::new("WASM_BLK", Vector3::new(200.0, 0.0, 0.0)).with_array(2, 2, 100.0, 80.0);
        doc.add_entity(EntityType::Insert(minsert)).unwrap();

        let dwg_bytes = DwgWriter::write_to_vec(&doc).unwrap();
        let out = convert_dwg_bytes_to_dxf_string(&dwg_bytes, "ACAD2018", true).unwrap();
        let parsed = DxfReader::from_reader(Cursor::new(out.into_bytes()))
            .unwrap()
            .read()
            .unwrap();
        let poly_count = parsed
            .model_space_entities()
            .filter(|e| matches!(e, EntityType::LwPolyline(_)))
            .count();
        assert_eq!(poly_count, 5);
        assert!(parsed
            .model_space_entities()
            .any(|e| matches!(e, EntityType::Text(t) if t.value.contains("QTY: 12"))));
    }
}
