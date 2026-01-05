import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Apple, Play } from "lucide-react";

export default function TwoFactorAuth() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [otp, setOtp] = useState(new Array(6).fill(""));
  const [error, setError] = useState(false); // Track if validation failed

  const handleOtpChange = (element, index) => {
    if (isNaN(element.value)) return false;
    
    const newOtp = [...otp];
    newOtp[index] = element.value;
    setOtp(newOtp);

    // Clear error state when user starts typing
    if (error) setError(false);

    // Auto-focus next input
    if (element.nextSibling && element.value) {
      element.nextSibling.focus();
    }
  };

  const handleVerify = () => {
    // Check if any fields are empty
    const isComplete = otp.every((digit) => digit !== "");
    
    if (isComplete) {
      setError(false);
      navigate("/dashboard");
    } else {
      setError(true);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B1120] p-4 font-sans text-white">
      <div className="w-full max-w-[480px] rounded-[32px] border border-gray-800/60 bg-[#111827] p-10 shadow-2xl">
        
        {/* Progress Bar */}
        <div className="mb-10 flex gap-2">
          <div className={`h-1.5 w-12 rounded-full ${step >= 1 ? "bg-[#8B5CF6]" : "bg-gray-800"}`} />
          <div className={`h-1.5 w-12 rounded-full ${step >= 2 ? "bg-[#8B5CF6]" : "bg-gray-800"}`} />
          <div className={`h-1.5 w-12 rounded-full ${step >= 3 ? "bg-[#8B5CF6]" : "bg-gray-800"}`} />
        </div>

        {/* STEP 1: DOWNLOAD APP */}
        {step === 1 && (
          <div className="flex flex-col">
            <p className="mb-2 text-sm text-gray-400">Download and Install Authentication App</p>
            <h2 className="mb-12 text-xl font-bold leading-tight">Get the Google Authenticator App from the app store or playstore</h2>
            <div className="mb-14 flex items-center gap-8">
              <div className="flex items-center gap-2"><Play className="fill-white" size={24} /><div><p className="text-[10px] text-gray-400 uppercase">Download from</p><p className="text-sm font-bold">Google Playstore</p></div></div>
              <div className="flex items-center gap-2"><Apple className="fill-white" size={24} /><div><p className="text-[10px] text-gray-400 uppercase">Download from</p><p className="text-sm font-bold">App Store</p></div></div>
            </div>
            <button onClick={() => setStep(2)} className="w-full rounded-2xl bg-gradient-to-r from-[#0081FF] to-[#8B5CF6] py-4 text-lg font-bold shadow-lg">Continue</button>
          </div>
        )}

        {/* STEP 2: SCAN QR */}
        {step === 2 && (
          <div className="flex flex-col text-center">
            <div className="text-left">
              <p className="mb-2 text-sm text-gray-400">Scan QR code</p>
              <h2 className="mb-3 text-xl font-bold">Scan this QR code in the authenticator app</h2>
              <p className="mb-8 text-xs text-gray-400 leading-relaxed">If you are unable to scan the QR code, please enter this code manually into the app.</p>
            </div>
            <div className="mb-2 self-center rounded-2xl bg-white p-4">
              <img src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=IDUAJJXITUXD6463&color=8B5CF6" alt="QR" className="w-40 h-40" />
            </div>
            <p className="mb-10 text-[10px] text-gray-400 uppercase tracking-widest">Scan code</p>
            <div className="mb-10 flex gap-2">
              <div className="flex-1 rounded-xl border border-gray-700 bg-[#1A2333] p-4 text-left font-mono text-sm text-gray-300">IDUAJJXITUXD6463</div>
              <button className="flex items-center gap-2 rounded-xl border border-gray-700 bg-[#1A2333] px-4 text-sm text-[#8B5CF6]"><Copy size={16} /> Copy</button>
            </div>
            <button onClick={() => setStep(3)} className="mb-4 w-full rounded-2xl bg-gradient-to-r from-[#0081FF] to-[#8B5CF6] py-4 font-bold">Continue</button>
            <button onClick={() => setStep(1)} className="text-sm text-gray-400">Back</button>
          </div>
        )}

        {/* STEP 3: VERIFY */}
        {step === 3 && (
          <div className="flex flex-col">
            <p className="mb-2 text-sm text-gray-400">Enable Authenticator</p>
            <h2 className="mb-12 text-xl font-bold leading-tight">Enter the 6-digit code from Google Authenticator App to enable authenticator</h2>
            <p className="mb-4 text-sm font-semibold text-gray-300">Enter Authentication Code</p>
            
            <div className="mb-14 flex justify-between gap-2">
              {otp.map((data, index) => (
                <input
                  key={index}
                  type="text"
                  maxLength="1"
                  value={data}
                  onChange={(e) => handleOtpChange(e.target, index)}
                  className={`h-16 w-12 rounded-xl border bg-[#1A2333] text-center text-2xl font-bold outline-none transition-all 
                    ${error && !data ? "border-red-500 shadow-[0_0_10px_rgba(239,68,68,0.2)]" : "border-gray-700"} 
                    focus:border-[#0081FF]`}
                />
              ))}
            </div>

            <button 
              onClick={handleVerify} 
              className="mb-6 w-full rounded-2xl bg-gradient-to-r from-[#0081FF] to-[#8B5CF6] py-4 font-bold shadow-lg hover:opacity-90 transition-opacity"
            >
              Enable Authenticator
            </button>
            
            <button onClick={() => { setStep(2); setError(false); }} className="self-center text-sm text-gray-400">Back</button>
          </div>
        )}
      </div>
    </div>
  );
}
