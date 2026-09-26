import React, { useEffect, useRef, useState } from 'react';
import { useInView } from '@/hooks/useInView';

export function Counter({ target, suffix = '', duration = 2400, format = false }) {
	const [val, setVal] = useState(0);
	const [ref, inView] = useInView(0.3);
	const started = useRef(false);

	useEffect(() => {
		if (!inView || started.current) return;
		started.current = true;
		const start = performance.now();
		const numTarget = parseFloat(target);

		const tick = (now) => {
			const p = Math.min((now - start) / duration, 1);
			const ease = 1 - Math.pow(1 - p, 4);
			const cur = numTarget * ease;
			setVal(cur);
			if (p < 1) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}, [inView, target, duration]);

	let displayVal;
	if (format) {
		displayVal = Math.round(val).toLocaleString('en-US');
	} else {
		const isFloat = String(target).includes('.');
		displayVal = isFloat ? val.toFixed(1) : Math.round(val);
	}

	return <span ref={ref}>{displayVal}{suffix}</span>;
}

export function AnimatedBars() {
	const [ref, inView] = useInView(0.2);
	const [hoverCount, setHoverCount] = useState(0);
	const [animated, setAnimated] = useState(false);

	useEffect(() => {
		if (hoverCount > 0) {
			setAnimated(false);
			const t = setTimeout(() => setAnimated(true), 50);
			return () => clearTimeout(t);
		}
		if (inView) setAnimated(true);
	}, [hoverCount, inView]);

	const heights = [35, 55, 40, 70, 45, 85, 60, 90, 75, 95, 80, 100];

	return (
		<div
			ref={ref}
			style={{ height: 110, display: 'flex', alignItems: 'flex-end', gap: 6, cursor: 'pointer' }}
			onMouseEnter={() => setHoverCount(c => c + 1)}
		>
			{heights.map((h, i) => (
				<div key={i}
					style={{
						flex: 1,
						borderRadius: '6px 6px 0 0',
						background: `linear-gradient(180deg, rgba(var(--c-main-rgb),${0.3 + (h / 100) * 0.7}) 0%, rgba(var(--c-main-rgb),0.05) 100%)`,
						height: `${h}%`,
						transformOrigin: 'bottom',
						transform: animated ? 'scaleY(1)' : 'scaleY(0)',
						transition: animated ? `transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1) ${i * 0.05}s, filter 0.3s ease` : 'none',
					}}
					onMouseEnter={(e) => { e.currentTarget.style.filter = 'brightness(1.5) drop-shadow(0 0 16px rgba(var(--c-main-rgb),0.6))'; }}
					onMouseLeave={(e) => { e.currentTarget.style.filter = 'none'; }}
				/>
			))}
		</div>
	);
}

export function AnimatedCircle({ score, label, color, delay = 0, valueSize = 22, labelSize = 12 }) {
	const [ref, inView] = useInView(0.2);
	const [hoverCount, setHoverCount] = useState(0);
	const [animatedScore, setAnimatedScore] = useState(0);
	const [isHovered, setIsHovered] = useState(false);
	const circumference = 213.6;

	useEffect(() => {
		if (hoverCount > 0) {
			setAnimatedScore(0);
			const timer = setTimeout(() => setAnimatedScore(score), 50);
			return () => clearTimeout(timer);
		}
		if (inView) setAnimatedScore(score);
	}, [hoverCount, score, inView]);

	return (
		<div ref={ref} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, animationDelay: `${delay}s` }}>
			<div
				style={{ position: 'relative', width: 84, height: 84, cursor: 'pointer' }}
				onMouseEnter={() => { setIsHovered(true); setHoverCount(c => c + 1); }}
				onMouseLeave={() => setIsHovered(false)}
			>
				<svg style={{ width: 84, height: 84, transform: 'rotate(-90deg)' }} viewBox="0 0 84 84">
					<circle cx="42" cy="42" r="34" fill="none" stroke="rgba(150,150,150,0.15)" strokeWidth="6" />
					<circle
						cx="42"
						cy="42"
						r="34"
						fill="none"
						stroke={color}
						strokeWidth="6"
						strokeLinecap="round"
						strokeDasharray={`${circumference} ${circumference}`}
						style={{
							strokeDashoffset: circumference - (animatedScore / 100) * circumference,
							transition: animatedScore === 0 ? 'none' : 'stroke-dashoffset 1.5s cubic-bezier(0.22, 1, 0.36, 1)',
							filter: `drop-shadow(0 0 ${isHovered ? '8px' : '4px'} ${color}66)`,
						}}
					/>
				</svg>
				<div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: valueSize, fontWeight: 300, color: 'inherit', transition: 'transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)', transform: isHovered ? 'scale(1.1)' : 'scale(1)' }}>
					{animatedScore > 0 ? <Counter key={hoverCount} target={animatedScore} duration={1500} /> : '0'}
				</div>
			</div>
			<span style={{ fontSize: labelSize, fontWeight: 600, opacity: 0.6, color: 'inherit' }}>{label}</span>
		</div>
	);
}