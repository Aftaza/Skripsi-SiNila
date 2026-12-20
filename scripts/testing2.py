import os
import cv2
import numpy as np
import onnxruntime as ort

MODEL_PATH = "clarity_model.onnx"
IMAGE_FOLDER = "imagetest/"

IMG_SIZE = 160
THRESHOLD = 0.5

session = ort.InferenceSession(
    MODEL_PATH,
    providers=["CPUExecutionProvider"]
)

input_name = session.get_inputs()[0].name

for filename in sorted(os.listdir(IMAGE_FOLDER)):

    if not filename.lower().endswith((".jpg", ".jpeg", ".png")):
        continue

    path = os.path.join(IMAGE_FOLDER, filename)

    image = cv2.imread(path)

    if image is None:
        continue

    rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    rgb = cv2.resize(rgb, (IMG_SIZE, IMG_SIZE))

    input_tensor = rgb.astype(np.float32)
    input_tensor = np.expand_dims(input_tensor, 0)

    output = session.run(None, {input_name: input_tensor})

    p_bersih = float(output[0][0][0])

    label = "BERSIH" if p_bersih >= THRESHOLD else "KERUH"

    print(f"{filename:25s} -> {label:7s} ({p_bersih:.4f})")

    # ---------- tampilkan gambar ----------
    tampil = image.copy()

    warna = (0,255,0) if label=="BERSIH" else (0,0,255)

    cv2.putText(
        tampil,
        f"{label} ({p_bersih:.3f})",
        (10,30),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.9,
        warna,
        2
    )

    cv2.imshow("Hasil Prediksi", tampil)

    key = cv2.waitKey(0)

    # tekan ESC untuk keluar
    if key == 27:
        break

cv2.destroyAllWindows()