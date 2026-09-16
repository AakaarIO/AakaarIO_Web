import React from 'react';
import { useInView } from '@/hooks/useInView';

export function Reveal({ children, delay, from, style }) {
	const d = delay || 0;
	const f = from || 'bottom';
	const s = style || {};
	const [ref, inView] = useInView(0.06);
	const tx = f === 'left' ? `translateX(${inView ? 0 : -50}px)` : f === 'right' ? `translateX(${inView ? 0 : 50}px)` : `translateY(${inView ? 0 : 50}px)`;
	return (
		<div ref={ref} style={{ ...s, opacity: inView ? 1 : 0, transform: tx, transition: `opacity 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s, transform 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s` }}>
			{children}
		</div>
	);
}

export function SplitReveal({ text, className, style, delay, tag, highlight = [] }) {
	const s = style || {};
	const d = delay || 0;
	const Tag = tag || 'h2';
	const [ref, inView] = useInView(0.1);
	const words = String(text || '').split(' ');
	return (
		<Tag ref={ref} style={{ ...s, overflow: 'hidden', display: 'flex', flexWrap: 'wrap', gap: '0 0.26em' }}>
			{words.map((word, wi) => {
				const clean = word.replace(/[^a-zA-Z0-9]/g, '');
				const isHighlighted = highlight.includes(word) || highlight.includes(clean);
				return (
					<span key={wi} style={{ display: 'inline-block', overflow: 'hidden' }}>
						<span className={className} style={{ display: 'inline-block', opacity: inView ? 1 : 0, transform: inView ? 'translateY(0)' : 'translateY(115%)', transition: `opacity 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s, transform 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s`, color: isHighlighted ? 'var(--c-main)' : 'inherit' }}>
							{word}
						</span>
					</span>
				);
			})}
		</Tag>
	);
}