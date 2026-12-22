import Records.Edits
namespace Boundary
open Visible Edits
open Business (Schema put)

-- Each binder has a fresh identity, including binders in nested signatures.
-- A face records only information relevant to field uniqueness. Both sides
-- of a function type must be well formed, regardless of variance.
abbrev Label := Nat × Nat  -- remainder identity and field identity
abbrev Env := Nat → Schema
inductive Face
  | scalar
  | row (r : Nat) (fields : List Nat)
  | both (l r : Face)
  | arrow (arg result : Face)
  | vector (a : Face)
  deriving Repr

def absent (e : Env) (k : Label) := e k.1 k.2 = none
def lacks (e : Env) (xs : List Label) := ∀ k ∈ xs, absent e k

-- A row occurrence presupposes distinct explicit names. No explicit
-- field may occur again in its shared remainder.
def fits (e : Env) : Face → Prop
  | .scalar => True
  | .row r names => ∀ k ∈ names, e r k = none
  | .both a b | .arrow a b => fits e a ∧ fits e b
  | .vector a => fits e a

def visible : Face → List Label
  | .scalar => []
  | .row r names => names.map (fun k => (r,k))
  | .both a b | .arrow a b => visible a ++ visible b
  | .vector a => visible a

theorem wholeFace (e : Env) (f : Face) : fits e f ↔ lacks e (visible f) := by
  induction f with
  | scalar => simp [lacks,visible,fits]
  | row r ks => simp [fits,lacks,visible,absent]
  | both a b ha hb | arrow a b ha hb =>
    rw [fits, ha, hb, visible]
    simp [lacks,or_imp,forall_and]
  | vector a ha => exact ha

def residual (f : Face) (need : List Label) :=
  (need.eraseDups).filter (· ∉ visible f)

theorem mem (f : Face) (need : List Label) (k : Label) :
    k ∈ residual f need ↔ k ∈ need ∧ k ∉ visible f := by
  simp [residual]

-- Dropping only implied exclusions gives exactly the same instances.
theorem exactExport (f : Face) (need : List Label) (e : Env) :
    (fits e f ∧ lacks e need) ↔ (fits e f ∧ lacks e (residual f need)) := by
  rw [wholeFace]
  constructor
  · exact fun h => ⟨h.1, fun k hk => h.2 k ((mem ..).mp hk).1⟩
  · rintro ⟨ok,rest⟩
    refine ⟨ok,fun k hk => ?_⟩
    by_cases v : k ∈ visible f
    · exact ok k v
    · exact rest k ((mem ..).mpr ⟨hk,v⟩)

-- The absence-only fragment has an exact entailment test. A single
-- previously unknown field supplies a finite countermodel.
def witness (k : Label) : Env := fun r j =>
  if (r,j) = k then some (.atom 0) else none

theorem test (k : Label) (xs : List Label) : lacks (witness k) xs ↔ k ∉ xs := by
  simp [lacks,absent,witness]
  grind

theorem sufficientIff (f : Face) (need written : List Label) :
    (∀ e, fits e f → lacks e written → lacks e need) ↔
      residual f need ⊆ written := by
  constructor
  · intro h k hk
    obtain ⟨inNeed,hidden⟩ := (mem ..).mp hk
    apply Classical.byContradiction
    intro missed
    have counter := h (witness k) ((wholeFace ..).mpr ((test ..).mpr hidden))
      ((test ..).mpr missed)
    exact (test ..).mp counter inNeed
  · intro sub e ok w
    exact ((exactExport ..).mpr ⟨ok,fun k hk => w k (sub hk)⟩).2

-- Link the finite list to input requirements inferred from the
-- sequential model. The subject here is the original complete input.
def exclusions (es : List Step) :=
  (es.map Step.key).filter fun k =>
    match Edits.first es k with
    | some none => true
    | _ => false

theorem mentioned {k : Nat} {a : Option Shape} (es : List Step)
    (h : Edits.first es k = some a) : k ∈ es.map Step.key := by
  induction es with
  | nil => contradiction
  | cons e es ih =>
    by_cases x : k = e.key
    · simp [x]
    · exact List.mem_cons_of_mem _ (ih (by simpa [Edits.first,x] using h))

theorem exclusionsIff (es : List Step) (k : Nat) :
    k ∈ exclusions es ↔ Edits.first es k = some none := by
  simp only [exclusions,List.mem_filter]
  cases h : Edits.first es k with
  | none => simp
  | some a =>
    cases a with
    | none => simp [mentioned es h]
    | some t => simp

def positive (ρ : Sub) (es : List Step) (p : Schema) :=
  ∀ k t, Edits.first es k = some (some t) → p k = some (act ρ t)

theorem decompose (ρ : Sub) (es : List Step) (p : Schema) :
    inputs ρ es p ↔ positive ρ es p ∧ ∀ k ∈ exclusions es, p k = none := by
  constructor
  · intro h
    exact ⟨fun k t ht => h k (some t) ht, fun k hk => h k none ((exclusionsIff ..).mp hk)⟩
  · rintro ⟨pos,neg⟩ k (_|t) h
    · exact neg k ((exclusionsIff ..).mpr h)
    · exact pos k t h

-- Composition checks the second operation against the intermediate schema.
theorem seq (ρ : Sub) (xs ys : List Step) (p : Schema) :
    valid ρ (xs ++ ys) p ↔ valid ρ xs p ∧ valid ρ ys (run ρ xs p) := by
  induction xs generalizing p with
  | nil => simp [valid,run]
  | cons a xs ih => simp only [List.cons_append,valid,run,ih,and_assoc]

end Boundary
