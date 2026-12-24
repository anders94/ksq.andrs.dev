// The raw city data is thousands of files that the site never reads: watching them keeps the dev server busy.
export default { server: { watch: { ignored: ['**/data/raw/**'] } } };
