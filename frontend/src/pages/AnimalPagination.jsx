export default function AnimalPagination({ data, loading, onPage, label = 'Animal listing pages' }) {
    if (!data || (data.page === 1 && data.total <= data.limit)) return null;
    return (
        <nav className="animal-pagination" aria-label={label}>
            <button disabled={loading || data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
            <span>Page {data.page} of {Math.max(1, Math.ceil(data.total / data.limit))}</span>
            <button disabled={loading || data.page * data.limit >= data.total} onClick={() => onPage(data.page + 1)}>Next</button>
        </nav>
    );
}
