from flask import Flask, render_template, request, jsonify

app = Flask(__name__)

# Route 1: Serve the Frontend (The HTML page)
@app.route('/')
def index():
    return render_template('index.html')

# Route 2: The API Backend (Processes data)
@app.route('/process', methods=['POST'])
def process_data():
    # Get data sent from the frontend
    user_input = request.json.get('user_data')
    
    # Logic: Let's just reverse the string as a simple "backend" task
    result = f"Backend received: '{user_input}'. Processed: '{user_input[::-1]}'"
    
    # Send a JSON response back to the frontend
    return jsonify({"message": result})

if __name__ == '__main__':
    app.run(debug=True)