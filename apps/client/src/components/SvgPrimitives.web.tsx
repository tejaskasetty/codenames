import React, { type SVGProps } from 'react';

/** Browser backend: identical drawing data, with native browser SVG elements. */
export default function Svg(props: SVGProps<SVGSVGElement>) { return <svg {...props}/>; }
export function Circle(props: SVGProps<SVGCircleElement>) { return <circle {...props}/>; }
export function Ellipse(props: SVGProps<SVGEllipseElement>) { return <ellipse {...props}/>; }
export function G(props: SVGProps<SVGGElement>) { return <g {...props}/>; }
export function Line(props: SVGProps<SVGLineElement>) { return <line {...props}/>; }
export function Path(props: SVGProps<SVGPathElement>) { return <path {...props}/>; }
