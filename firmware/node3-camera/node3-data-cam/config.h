#pragma once

#define WIFI_SSID       "GANTI_SSID_WIFI"
#define WIFI_PASSWORD   "GANTI_PASSWORD_WIFI"

#define MQTT_BROKER     "GANTI_IP_SERVER"
#define MQTT_PORT       1883
#define NODE_ID         "node3"

// MQTT topics
#define TOPIC_STATUS         "sinila/node3/status"
#define TOPIC_SNAPSHOT_CMD   "sinila/node3/snapshot/command"
#define TOPIC_SNAPSHOT_DONE  "sinila/node3/snapshot/done"
#define TOPIC_NODE1_TEL      "sinila/node1/telemetry"
#define TOPIC_CV_CONTROL     "sinila/node3/cv/control"

// Backend HTTP upload endpoint
#define BACKEND_HOST         "GANTI_IP_SERVER"
#define BACKEND_PORT         80
#define SNAPSHOT_UPLOAD_PATH "/api/snapshot/upload"

// Hardware
#define IR_LED_PIN       13   // GPIO 13
#define JPEG_QUALITY     10   // 0-63, makin kecil makin bagus (32→10 untuk dataset training)

// Timing
#define RECONNECT_INTERVAL  5000   // ms
#define HEARTBEAT_INTERVAL  60000  // ms

// AI-Thinker ESP32-CAM OV2640 pin mapping
#define PWDN_GPIO_NUM   32
#define RESET_GPIO_NUM  -1
#define XCLK_GPIO_NUM    0
#define SIOD_GPIO_NUM   26
#define SIOC_GPIO_NUM   27
#define Y9_GPIO_NUM     35
#define Y8_GPIO_NUM     34
#define Y7_GPIO_NUM     39
#define Y6_GPIO_NUM     36
#define Y5_GPIO_NUM     21
#define Y4_GPIO_NUM     19
#define Y3_GPIO_NUM     18
#define Y2_GPIO_NUM      5
#define VSYNC_GPIO_NUM  25
#define HREF_GPIO_NUM   23
#define PCLK_GPIO_NUM   22
