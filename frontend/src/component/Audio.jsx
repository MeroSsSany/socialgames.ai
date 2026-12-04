import { useEffect, useRef, useState } from "react";

export function useAudioStreamer(socket) {
    const [isPlaying, setIsPlaying] = useState(false);
    const audioCtxRef = useRef(null);
    const nextStartTimeRef = useRef(0);
    const sampleRateRef = useRef(24000);

    // Leftover odd byte queue for alignment
    const leftoverByteRef = useRef(null);

    useEffect(() => {
        if (!socket) return;

        const initAudioContext = (sampleRate) => {
            if (!audioCtxRef.current) {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                audioCtxRef.current = new AudioContext({ sampleRate });
            }
            if (audioCtxRef.current.state === "suspended") {
                audioCtxRef.current.resume();
            }
        };

        const handleAudioStart = (data) => {
            const sampleRate = data?.sampleRate || 24000;
            sampleRateRef.current = sampleRate;
            initAudioContext(sampleRate);
            setIsPlaying(true);
            leftoverByteRef.current = null;
            nextStartTimeRef.current = audioCtxRef.current ? audioCtxRef.current.currentTime : 0;
        };

        const handleAudioChunk = (incomingBuffer) => {
            if (!audioCtxRef.current) return;
            const audioCtx = audioCtxRef.current;

            let rawBytes;
            if (leftoverByteRef.current) {
                const combined = new Uint8Array(leftoverByteRef.current.length + incomingBuffer.byteLength);
                combined.set(leftoverByteRef.current, 0);
                combined.set(new Uint8Array(incomingBuffer), leftoverByteRef.current.length);
                rawBytes = combined;
                leftoverByteRef.current = null;
            } else {
                rawBytes = new Uint8Array(incomingBuffer);
            }

            if (rawBytes.byteLength % 2 !== 0) {
                leftoverByteRef.current = rawBytes.slice(rawBytes.byteLength - 1);
                rawBytes = rawBytes.slice(0, rawBytes.byteLength - 1);
            }

            if (rawBytes.byteLength === 0) return;

            const int16Array = new Int16Array(
                rawBytes.buffer,
                rawBytes.byteOffset,
                rawBytes.byteLength / 2
            );

            const float32Array = new Float32Array(int16Array.length);
            for (let i = 0; i < int16Array.length; i++) {
                float32Array[i] = int16Array[i] / 32768;
            }

            const audioBuffer = audioCtx.createBuffer(1, float32Array.length, sampleRateRef.current);
            audioBuffer.getChannelData(0).set(float32Array);

            const source = audioCtx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(audioCtx.destination);

            const currentTime = audioCtx.currentTime;
            const startTime = Math.max(currentTime, nextStartTimeRef.current);

            source.start(startTime);
            nextStartTimeRef.current = startTime + audioBuffer.duration;
        };

        const handleAudioEnd = () => {
            setIsPlaying(false);
            leftoverByteRef.current = null;
        };

        socket.on("audio_start", handleAudioStart);
        socket.on("audio_chunk", handleAudioChunk);
        socket.on("audio_end", handleAudioEnd);

        return () => {
            socket.off("audio_start", handleAudioStart);
            socket.off("audio_chunk", handleAudioChunk);
            socket.off("audio_end", handleAudioEnd);
        };
    }, [socket]);

    return { isPlaying };
}