"""sscpc.core — logic điều khiển chung, KHÔNG phụ thuộc hệ điều hành.

    hub.py       nhận lệnh từ điện thoại, chuyển tới dịch vụ, trả ack; ảnh chụp trạng thái khi nối
    app.py       chạy server (WebSocket + adb reverse + vòng nền)
    ws.py        WebSocket RFC 6455 tối giản
    audio.py     âm lượng / mic / thiết bị ra / độ sáng (kiểm tra lệnh, gom sự kiện)
    media.py     chọn trình phát, dựng message "media", phát hiện tua
    stats.py     CPU / RAM / mạng / ổ đĩa (psutil) + phần riêng từ StatsBackend
    system.py    khóa máy / mở app / chuông (chính sách --dry-run)
    timer.py     hẹn giờ chạy ở PC, giảm dần âm lượng, hành động khi hết giờ
    viz.py       phân tích phổ cho sóng âm
    keys.py      đếm tốc độ gõ (đăng ký / nhịp gửi)
    weather.py   thời tiết (Open-Meteo)
    lyrics.py    lời bài hát chạy theo nhạc (LRCLIB)
    android.py   điều khiển đồng loạt thiết bị Android qua adb / fastboot (công cụ đa nền tảng)

Mọi thao tác với máy đi qua backend trong sscpc.platform (xem platform/base.py).
"""
