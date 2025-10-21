#!/usr/bin/env python3
import requests
import time
import random

# Server URL
SERVER_URL = "http://localhost:3000/api"

# Sample data that matches the expected format
def get_sample_data():
    return {
        "furnaceTemperature": round(random.uniform(20.0, 80.0), 1),
        "boilerTemperature": round(random.uniform(15.0, 70.0), 1),
        "isPumpOn": random.choice([True, False]),
        "deviceVersion": "1.0.0",
        "localIP": "192.168.1.100"
    }

def send_data():
    try:
        data = get_sample_data()
        response = requests.post(SERVER_URL, json=data)
        
        if response.status_code == 200:
            print(f"✅ Data sent successfully: {data}")
        else:
            print(f"❌ Error {response.status_code}: {response.text}")
            
    except requests.exceptions.ConnectionError:
        print("❌ Connection failed - is the server running on localhost:3000?")
    except Exception as e:
        print(f"❌ Error: {e}")

if __name__ == "__main__":
    print("🚀 Starting test client - sending data every 5 seconds...")
    print("Press Ctrl+C to stop")
    
    try:
        while True:
            send_data()
            time.sleep(5)
    except KeyboardInterrupt:
        print("\n👋 Test client stopped")
