use tauri::image::Image;

/// Renders a crisp 16x16 RGBA Windows Taskbar overlay badge showing the due-card count
/// (1..9 or 9+) inside a high-contrast circle so the user can see SRS readiness directly
/// on the Windows Taskbar icon.
pub fn render_due_badge(due_count: usize, optimal_now: bool) -> Option<Image<'static>> {
    if due_count == 0 {
        return None;
    }

    const W: usize = 16;
    const H: usize = 16;
    let mut rgba = vec![0_u8; W * H * 4];

    // Warm golden-amber when optimal review window is open, deep indigo-slate for minor due count
    let (bg_r, bg_g, bg_b) = if optimal_now {
        (232_u8, 134_u8, 22_u8) // vibrant warm amber/gold
    } else {
        (44_u8, 74_u8, 110_u8) // calm nihongo indigo
    };

    // Draw anti-aliased circular badge with subtle crisp light rim
    let cx = 7.5_f32;
    let cy = 7.5_f32;
    for y in 0..H {
        for x in 0..W {
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            let dist = (dx * dx + dy * dy).sqrt();
            let idx = (y * W + x) * 4;
            if dist <= 6.5 {
                rgba[idx] = bg_r;
                rgba[idx + 1] = bg_g;
                rgba[idx + 2] = bg_b;
                rgba[idx + 3] = 255;
            } else if dist <= 7.6 {
                // Soft white rim for contrast against both light and dark Windows taskbars
                let alpha = ((7.6 - dist) / 1.1).clamp(0.0, 1.0);
                rgba[idx] = 252;
                rgba[idx + 1] = 250;
                rgba[idx + 2] = 246;
                rgba[idx + 3] = (alpha * 245.0).round() as u8;
            }
        }
    }

    let put_px = |buf: &mut [u8], x: usize, y: usize| {
        if x < W && y < H {
            let idx = (y * W + x) * 4;
            buf[idx] = 255;
            buf[idx + 1] = 255;
            buf[idx + 2] = 255;
            buf[idx + 3] = 255;
        }
    };

    if due_count <= 9 {
        draw_digit(&mut rgba, &put_px, due_count as u8, 6, 4);
    } else {
        // Draw "9+" tightly centered
        draw_digit(&mut rgba, &put_px, 9, 3, 4);
        // Compact '+' at x=9..13, y=6..10
        put_px(&mut rgba, 11, 6);
        put_px(&mut rgba, 11, 7);
        put_px(&mut rgba, 9, 8);
        put_px(&mut rgba, 10, 8);
        put_px(&mut rgba, 11, 8);
        put_px(&mut rgba, 12, 8);
        put_px(&mut rgba, 13, 8);
        put_px(&mut rgba, 11, 9);
        put_px(&mut rgba, 11, 10);
    }

    Some(Image::new_owned(rgba, W as u32, H as u32))
}

/// Crisp 5x7 bitmap digits (0-9) for 16x16 taskbar overlay readability.
fn draw_digit(buf: &mut [u8], put: &impl Fn(&mut [u8], usize, usize), digit: u8, ox: usize, oy: usize) {
    let glyph: [&str; 7] = match digit {
        1 => [
            "..#..",
            ".##..",
            "..#..",
            "..#..",
            "..#..",
            "..#..",
            ".###.",
        ],
        2 => [
            ".###.",
            "#...#",
            "....#",
            "..##.",
            ".#...",
            "#....",
            "#####",
        ],
        3 => [
            ".###.",
            "#...#",
            "....#",
            "..##.",
            "....#",
            "#...#",
            ".###.",
        ],
        4 => [
            "...#.",
            "..##.",
            ".#.#.",
            "#..#.",
            "#####",
            "...#.",
            "...#.",
        ],
        5 => [
            "#####",
            "#....",
            "####.",
            "....#",
            "....#",
            "#...#",
            ".###.",
        ],
        6 => [
            ".###.",
            "#....",
            "####.",
            "#...#",
            "#...#",
            "#...#",
            ".###.",
        ],
        7 => [
            "#####",
            "....#",
            "...#.",
            "..#..",
            ".#...",
            ".#...",
            ".#...",
        ],
        8 => [
            ".###.",
            "#...#",
            "#...#",
            ".###.",
            "#...#",
            "#...#",
            ".###.",
        ],
        9 => [
            ".###.",
            "#...#",
            "#...#",
            ".####",
            "....#",
            "...#.",
            ".##..",
        ],
        _ => [
            ".###.",
            "#...#",
            "#..##",
            "#.#.#",
            "##..#",
            "#...#",
            ".###.",
        ],
    };

    for (row, line) in glyph.iter().enumerate() {
        for (col, ch) in line.chars().enumerate() {
            if ch == '#' {
                put(buf, ox + col, oy + row);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_overlay_badge_for_due_counts() {
        assert!(render_due_badge(0, false).is_none());
        let b1 = render_due_badge(5, true).expect("badge for 5 due");
        assert_eq!(b1.width(), 16);
        assert_eq!(b1.height(), 16);
        assert_eq!(b1.rgba().len(), 16 * 16 * 4);

        let b_many = render_due_badge(24, false).expect("badge for 9+");
        assert_eq!(b_many.rgba().len(), 16 * 16 * 4);
    }
}
