import { ENDPOINTS, apiUrl } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { forAIContext } from '../_lib/elementStyle';
export function useAIChat({
  input,
  setMessages,
  setInput,
  setIsTyping,
  elements,
  router,
  saveToHistory,
  setElements,
  setPan,
  setZoom,
}) {
  const handleSendMessage = async () => {
    if (!input.trim()) return;
    
    const userMessage = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    const currentInput = input;
    setInput("");
    setIsTyping(true);

    try {
      const token = getToken();
      const response = await fetch(apiUrl(ENDPOINTS.designGenerate), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ 
          prompt: currentInput,
          context: forAIContext(elements) // Sending current canvas state for context-aware refinement
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          router.push('/login?next=/editor');
          return;
        }
        if (response.status === 402) throw new Error('You are out of credits for AI edits. Upgrade or top up to keep going.');
        throw new Error('Failed to generate design');
      }

      const data = await response.json();
      
      // --- DEBUGGING LOG ---
      console.log("Backend Response:", data);
      
      setIsTyping(false);
      
      // Update chat with AI response
      setMessages(prev => [...prev, { 
        role: 'ai', 
        content: data.message || "I've updated the design based on your instructions." 
      }]);

      // --- ROBUST DATA HANDLING ---
let newElements = [];

// Case 1: Backend response is:
// { elements: { code: "[{\"id\":\"btn-1\",\"content\":\"Show Now\"}]" } }
if (
    data.elements &&
    typeof data.elements === "object" &&
    typeof data.elements.code === "string"
) {
    try {
        newElements = JSON.parse(data.elements.code);
    } catch (parseError) {
        console.error("Failed to parse elements.code:", parseError);
    }
}

// Case 2: Backend response is:
// { elements: [...] }
else if (data.elements && Array.isArray(data.elements)) {
    newElements = data.elements;
}

// Case 3: Response itself is an array
else if (Array.isArray(data)) {
    newElements = data;
}

// Case 4: Response is:
// { data: [...] }
else if (data.data && Array.isArray(data.data)) {
    newElements = data.data;
}

// --- UPDATE EXISTING CANVAS ELEMENTS ---
if (newElements.length > 0) {
    saveToHistory();

    setElements(prevElements =>
        prevElements.map(element => {
            const update = newElements.find(
                item => item.id === element.id
            );

            if (update) {
                return {
                    ...element,
                    ...update
                };
            }

            return element;
        })
    );

    // Reset Pan/Zoom so the user can see the updated design
    const canvasWidth = window.innerWidth - 384;

    setPan({
        x: canvasWidth / 2,
        y: window.innerHeight / 2
    });

    setZoom(1);

    console.log(
        "State updated with elements:",
        newElements
    );
} else {
    console.error(
        "No valid elements array found in response:",
        data
    );
}
    } catch (error) {
      console.error('Error sending message:', error);
      setIsTyping(false);
      setMessages(prev => [...prev, { 
        role: 'ai', 
        content: "Sorry, I encountered an error while processing your request. Please check if the backend server is running." 
      }]);
    }
  };

  return { handleSendMessage };
}
