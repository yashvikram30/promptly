import db

def safe_path(path:str) -> str | None:
    """Return an error message if the path is bad, or None if it is fine."""
    if not path:
        return "The path is empty"
    
    if path[0] == "/":
        return "The path should not begin with '/'"

    if "\\" in path:
        return "The path should not contain backslashes"
    
    if ".." in path.split('/'):
        return "The path should not contain '..'"
    
    if len(path) > 100:
        return "The path is too long (more than 100 characters)"
    
    return None

def write_file(project_id, path, content):
    res = safe_path(path)
    
    if res is not None:
        return res

    if len(content) > 200000:
        return "File is too long (max 200k chars)"
    
    db.save_file(project_id, path, content)
    
    return f"Wrote {path}"

def read_file(project_id, path):
    res = safe_path(path)
    if res is not None:
        return res
    
    content = db.get_file(project_id, path)
    if content is None:
        return f"File not found: {path}"
    
    return content

def list_files(project_id):
    paths = db.list_file_paths(project_id)
    return "\n".join(paths) if paths else "No files yet"