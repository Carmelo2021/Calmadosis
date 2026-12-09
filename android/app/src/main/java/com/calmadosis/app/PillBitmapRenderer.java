package com.calmadosis.app;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;

/**
 * Renders crisp, high-contrast pill visuals (round, oval, capsule, drops, or sun when all done)
 * matching CalmaDosis's React PillVisual component for the 2x2 Android home screen widget.
 */
public final class PillBitmapRenderer {

    private static final int SIZE_PX = 256;

    private PillBitmapRenderer() {}

    private static int[] getPalette(String colorKey) {
        if (colorKey == null) colorKey = "teal";
        switch (colorKey) {
            case "sky":
                return new int[] {
                    Color.parseColor("#0369A1"), // primary
                    Color.parseColor("#BAE6FD"), // secondary
                    Color.parseColor("#F0F9FF"), // bg
                    Color.parseColor("#075985"), // stroke
                };
            case "amber":
                return new int[] {
                    Color.parseColor("#D97706"),
                    Color.parseColor("#FDE68A"),
                    Color.parseColor("#FFFBEB"),
                    Color.parseColor("#B45309"),
                };
            case "rose":
                return new int[] {
                    Color.parseColor("#BE123C"),
                    Color.parseColor("#FECDD3"),
                    Color.parseColor("#FFF1F2"),
                    Color.parseColor("#9F1239"),
                };
            case "emerald":
                return new int[] {
                    Color.parseColor("#15803D"),
                    Color.parseColor("#BBF7D0"),
                    Color.parseColor("#F0FDF4"),
                    Color.parseColor("#166534"),
                };
            case "slate":
                return new int[] {
                    Color.parseColor("#475569"),
                    Color.parseColor("#E2E8F0"),
                    Color.parseColor("#F8FAFC"),
                    Color.parseColor("#334155"),
                };
            case "teal":
            default:
                return new int[] {
                    Color.parseColor("#0F766E"),
                    Color.parseColor("#99F6E4"),
                    Color.parseColor("#F0FDFA"),
                    Color.parseColor("#115E59"),
                };
        }
    }

    public static Bitmap render(String shape, String colorKey) {
        Bitmap bitmap = Bitmap.createBitmap(SIZE_PX, SIZE_PX, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);

        int[] palette = getPalette("sun".equals(shape) ? "emerald" : colorKey);
        int primary = palette[0];
        int secondary = palette[1];
        int bg = palette[2];
        int stroke = palette[3];

        Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bgPaint.setStyle(Paint.Style.FILL);
        bgPaint.setColor(bg);
        RectF cardRect = new RectF(8f, 8f, SIZE_PX - 8f, SIZE_PX - 8f);
        canvas.drawRoundRect(cardRect, 56f, 56f, bgPaint);

        Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setStrokeWidth(7f);
        borderPaint.setColor(Color.argb(85, Color.red(stroke), Color.green(stroke), Color.blue(stroke)));
        canvas.drawRoundRect(cardRect, 56f, 56f, borderPaint);

        Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        fillPaint.setStyle(Paint.Style.FILL);
        fillPaint.setColor(secondary);

        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(14f);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setStrokeJoin(Paint.Join.ROUND);
        strokePaint.setColor(stroke);

        Paint highlightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        highlightPaint.setStyle(Paint.Style.STROKE);
        highlightPaint.setStrokeWidth(10f);
        highlightPaint.setStrokeCap(Paint.Cap.ROUND);
        highlightPaint.setColor(Color.argb(220, 255, 255, 255));

        float cx = SIZE_PX / 2f;
        float cy = SIZE_PX / 2f;

        if ("sun".equals(shape)) {
            fillPaint.setColor(Color.parseColor("#BBF7D0"));
            strokePaint.setColor(Color.parseColor("#15803D"));
            canvas.drawCircle(cx, cy, 42f, fillPaint);
            canvas.drawCircle(cx, cy, 42f, strokePaint);
            for (int i = 0; i < 8; i++) {
                double angle = Math.toRadians(i * 45.0);
                float x1 = (float) (cx + Math.cos(angle) * 62f);
                float y1 = (float) (cy + Math.sin(angle) * 62f);
                float x2 = (float) (cx + Math.cos(angle) * 82f);
                float y2 = (float) (cy + Math.sin(angle) * 82f);
                canvas.drawLine(x1, y1, x2, y2, strokePaint);
            }
            return bitmap;
        }

        if ("oval".equals(shape)) {
            RectF rect = new RectF(34f, 74f, SIZE_PX - 34f, SIZE_PX - 74f);
            canvas.drawRoundRect(rect, 54f, 54f, fillPaint);
            canvas.drawRoundRect(rect, 54f, 54f, strokePaint);
            canvas.drawLine(cx, 82f, cx, SIZE_PX - 82f, strokePaint);
            canvas.drawLine(64f, 106f, 100f, 106f, highlightPaint);
        } else if ("capsule".equals(shape)) {
            canvas.save();
            canvas.rotate(-32f, cx, cy);
            RectF capsuleRect = new RectF(38f, 78f, SIZE_PX - 38f, SIZE_PX - 78f);
            canvas.drawRoundRect(capsuleRect, 50f, 50f, fillPaint);

            // Right darker half clipped to capsule
            canvas.save();
            Path clipPath = new Path();
            clipPath.addRoundRect(capsuleRect, 50f, 50f, Path.Direction.CW);
            canvas.clipPath(clipPath);
            Paint primaryFill = new Paint(Paint.ANTI_ALIAS_FLAG);
            primaryFill.setStyle(Paint.Style.FILL);
            primaryFill.setColor(primary);
            canvas.drawRect(cx, capsuleRect.top, capsuleRect.right, capsuleRect.bottom, primaryFill);
            canvas.restore();

            canvas.drawRoundRect(capsuleRect, 50f, 50f, strokePaint);
            canvas.drawLine(68f, 108f, 104f, 108f, highlightPaint);
            canvas.restore();
        } else if ("drops".equals(shape)) {
            Path drop = new Path();
            drop.moveTo(cx, 40f);
            drop.cubicTo(cx, 40f, 60f, 114f, 60f, 158f);
            drop.cubicTo(60f, 196f, 90f, 220f, cx, 220f);
            drop.cubicTo(166f, 220f, 196f, 196f, 196f, 158f);
            drop.cubicTo(196f, 114f, cx, 40f, cx, 40f);
            drop.close();
            canvas.drawPath(drop, fillPaint);
            canvas.drawPath(drop, strokePaint);

            Paint accentArc = new Paint(Paint.ANTI_ALIAS_FLAG);
            accentArc.setStyle(Paint.Style.STROKE);
            accentArc.setStrokeWidth(13f);
            accentArc.setStrokeCap(Paint.Cap.ROUND);
            accentArc.setColor(primary);
            RectF arcRect = new RectF(94f, 128f, 162f, 192f);
            canvas.drawArc(arcRect, 120f, 70f, false, accentArc);
        } else {
            // Default: round scored pill
            canvas.drawCircle(cx, cy, 80f, fillPaint);
            canvas.drawCircle(cx, cy, 80f, strokePaint);
            canvas.drawLine(cx - 56f, cy, cx + 56f, cy, strokePaint);

            Paint dotHighlight = new Paint(Paint.ANTI_ALIAS_FLAG);
            dotHighlight.setStyle(Paint.Style.FILL);
            dotHighlight.setColor(Color.argb(225, 255, 255, 255));
            canvas.drawCircle(cx - 28f, cy - 32f, 12f, dotHighlight);
        }

        return bitmap;
    }
}
