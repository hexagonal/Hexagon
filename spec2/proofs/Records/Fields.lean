import Foundations.Scope
namespace Authority.Fields
open Visible Shape
-- The only independent choices for this fragment are an established
-- nominal declaration and a structural record. Choices have already been
-- collected from this receiver's equivalence class.
inductive Family | row | nominal (id : Nat) deriving DecidableEq, Repr

def selection (facts : List Family) : Option Family :=
  match facts with
  | [] => some .row
  | a :: rest => if rest.all (· == a) then some a else none

theorem selects (xs : List Family) (f : Family) :
    selection xs = some f ↔ (xs = [] → f = .row) ∧ ∀ x ∈ xs, x = f := by
  cases xs with
  | nil => simp [selection,eq_comm]
  | cons a xs =>
    simp only [selection]
    split
    next h =>
      have e : ∀ x ∈ xs, x = a := by simpa using h
      simp
      grind
    next h =>
      simp at h ⊢
      grind

theorem independent (p : xs.Perm ys) : selection xs = selection ys := by
  have h (f : Family) : selection xs = some f ↔ selection ys = some f := by
    have empty : xs = [] ↔ ys = [] := by
      have l := p.length_eq
      simp only [← List.length_eq_zero_iff,l]
    simp only [selects,empty,p.mem_iff]
  cases a : selection xs <;> cases b : selection ys <;> grind

-- A structural interpretation is any finite record with the required
-- fields. A nominal interpretation uses its accessible declaration only.
-- This table contains exactly the visible fields, already instantiated.
abbrev Table := String → Option Shape
abbrev Demands := List (String × Shape)
def reads (ρ : Sub) (table : Table) (ds : Demands) :=
  ∀ d ∈ ds, ∃ t, table d.1 = some t ∧ act ρ d.2 = act ρ t

def look (table : Table) : Demands → Option Equations
  | [] => some []
  | (name,x)::ds => do
    let t ← table name
    let rest ← look table ds
    return (x,t)::rest

theorem full (table : Table) (ds : Demands) (ρ : Sub) :
    reads ρ table ds ↔ ∃ eqs, look table ds = some eqs ∧ solves ρ eqs := by
  induction ds with
  | nil => simp [reads,look,solves]
  | cons d ds ih =>
    obtain ⟨name,x⟩ := d
    have e : reads ρ table ((name,x)::ds) ↔
        (∃ t, table name = some t ∧ act ρ x = act ρ t) ∧ reads ρ table ds := by
      simp [reads]
    rw [e,ih]
    cases h : table name <;> cases m : look table ds <;> simp [look,h,m,solves]

-- Share the requirement itself across a nested function boundary.
theorem combine (ρ : Sub) (tab : Table) (outer inner : Demands) :
    reads ρ tab (inner ++ outer) ↔ reads ρ tab inner ∧ reads ρ tab outer := by
  simp only [reads,List.mem_append,or_imp,forall_and]

-- Both requirements for one field must return the same type.
theorem oneType (h : reads ρ table ds) (u : (label,x) ∈ ds) (v : (label,y) ∈ ds) :
    act ρ x = act ρ y := by
  obtain ⟨a,m,p⟩ := h _ u
  obtain ⟨b,n,q⟩ := h _ v
  have e : a = b := Option.some.inj (m.symm.trans n)
  subst b
  exact p.trans q.symm

-- A visible name does not identify the declaration, and a private
-- field does not cause structural fallback.
def customer : Table := fun l => if l = "name" then some (atom 1) else none
def inaccessible : Table := fun _ => none
def ask : Demands := [("name",hole 0)]
#guard selection [] == some .row
#guard selection [.nominal 5] == some (.nominal 5)
#guard selection [.nominal 5,.row] == none
#guard selection [.nominal 5,.nominal 6] == none
#guard look customer ask == some [(hole 0,atom 1)]
#guard look inaccessible ask == none

theorem early :
    selection [] = some .row ∧ selection [.nominal 5] = some (.nominal 5) ∧
    selection [.row,.nominal 5] = none := by decide
end Authority.Fields
