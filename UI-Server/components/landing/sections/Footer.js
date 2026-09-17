// components/sections/Footer.js

import React from "react";

export default function Footer() {
    return (
        <footer style={{ backgroundColor: 'lightgray', padding: '48px 20px', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <p style={{ margin: 0, fontSize: 18, color: 'black', lineHeight: 1.6, textAlign: 'center', maxWidth: 1060, width: '100%' }}>
                © 2025 Aakaar.io Technologies. Built in India.
            </p>
        </footer>
    );
}