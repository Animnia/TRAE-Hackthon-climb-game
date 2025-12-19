import os
import cv2
import numpy as np
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from rembg import remove
from PIL import Image
import io
import uuid

app = Flask(__name__)
CORS(app)

UPLOAD_FOLDER = 'uploads'
PROCESSED_FOLDER = 'processed'
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(PROCESSED_FOLDER, exist_ok=True)

@app.route('/processed/<path:filename>')
def serve_processed(filename):
    return send_from_directory(PROCESSED_FOLDER, filename)

@app.route('/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({'error': 'No file part'}), 400
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No selected file'}), 400

    if file:
        # Generate unique filename
        filename = str(uuid.uuid4()) + '.png'
        filepath = os.path.join(UPLOAD_FOLDER, filename)
        file.save(filepath)

        try:
            # 1. Remove background using rembg
            with open(filepath, 'rb') as i:
                input_data = i.read()
                output_data = remove(input_data)
            
            processed_filename = 'processed_' + filename
            processed_path = os.path.join(PROCESSED_FOLDER, processed_filename)
            
            with open(processed_path, 'wb') as o:
                o.write(output_data)

            # 2. Generate collision polygon using OpenCV
            # Read the processed image (with alpha channel)
            img = cv2.imread(processed_path, cv2.IMREAD_UNCHANGED)
            
            # Extract alpha channel
            alpha_channel = img[:, :, 3]
            
            # Threshold alpha channel to get binary mask
            _, binary = cv2.threshold(alpha_channel, 127, 255, cv2.THRESH_BINARY)
            
            # Find contours
            contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            
            polygons = []
            if contours:
                # Get the largest contour (main object)
                largest_contour = max(contours, key=cv2.contourArea)
                
                # Simplify contour (Ramer-Douglas-Peucker algorithm)
                epsilon = 0.005 * cv2.arcLength(largest_contour, True)
                approx = cv2.approxPolyDP(largest_contour, epsilon, True)
                
                # Convert to list of points [[x, y], ...]
                # Normalize points relative to image center/size if needed, 
                # but for now we return pixel coordinates relative to top-left.
                # Client needs to offset them to center.
                h, w = img.shape[:2]
                cx, cy = w / 2, h / 2
                
                for point in approx:
                    x, y = point[0]
                    # Offset to center (Matter.js uses center as origin for bodies usually, 
                    # but Vertices.fromPath assumes top-left or handled by user. 
                    # Let's return relative to image center for easier physics body creation)
                    polygons.append({'x': int(x - cx), 'y': int(y - cy)})

            return jsonify({
                'url': f'http://127.0.0.1:5000/processed/{processed_filename}',
                'width': img.shape[1],
                'height': img.shape[0],
                'vertices': polygons
            })

        except Exception as e:
            return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
