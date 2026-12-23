const SHAPES = {
  trip: "M3 7h11v9H3zM14 10h4l3 3v3h-7zM5.7 17.5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M15.2 17.5a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0",
  alerts: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4",
  more: "M4 7h16M4 12h16M4 17h16",
  share: "M12 15V3.5M8.5 7 12 3.5 15.5 7M7 10.5H5.5v10h13v-10H17",
  back: "M15 5l-7 7 7 7",
};

export const Icon = ({ name, size = 26 }: { name: keyof typeof SHAPES; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={SHAPES[name]} />
  </svg>
);
