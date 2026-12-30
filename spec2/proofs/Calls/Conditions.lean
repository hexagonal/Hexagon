import Calls.Slot
namespace CallStudy
namespace Conditions
open Inheritance Choice Simple
-- A known constructor with one or two component subjects. For a unary
-- constructor the right branch is unused. Slots can occur several times.
inductive Subject (n : Nat) where
  | slot (i : Fin n)
  | node (head : Nat) (left right : Subject n)
abbrev Bases (m : Nat) := Face m × Face m
abbrev Table (m : Nat) := Nat → Fin m → Option (Bases m)
variable {m n : Nat}
def extendsTable (a b : Table m) :=
  ∀ h c r, a h c = some r → b h c = some r
def rules (t : Table m) (h : Nat) : Face m → Option (Bases m)
  | [] => some ([],[])
  | c::cs => do
    let r ← t h c
    let rest ← rules t h cs
    return (r.1 ++ rest.1,r.2 ++ rest.2)
theorem rulesStay {a b : Table m} (e : extendsTable a b) (h : Nat)
    (s : Face m) (r : Bases m) (k : rules a h s = some r) : rules b h s = some r := by
  induction s generalizing r with
  | nil => exact k
  | cons c cs ih =>
    simp only [rules,bind,Option.bind_eq_some_iff] at k
    obtain ⟨x,hx,y,hy,he⟩ := k
    simp only [rules,e h c x hx,ih y hy,bind,Option.bind_some]
    exact he

-- An absent instance at a required known head is a hard failure.
-- At a slot there is *no* lookup, even if only one instance is available.
def expand (t : Table m) : Subject n → Face m → Option (Fin n → Face m)
  | .slot i,s => some fun j => if j = i then s else []
  | .node h a b,s => do
    let r ← rules t h s
    let x ← expand t a r.1
    let y ← expand t b r.2
    return fun i => x i ++ y i
theorem expandStay {a b : Table m} (e : extendsTable a b) (sub : Subject n)
    (s : Face m) (u : Fin n → Face m) (k : expand a sub s = some u) :
    expand b sub s = some u := by
  induction sub generalizing s u with
  | slot => exact k
  | node h l r left right =>
    simp only [expand,bind,Option.bind_eq_some_iff] at k
    obtain ⟨v,hv,x,hx,y,hy,he⟩ := k
    simp only [expand,rulesStay e h _ v hv,left _ x hx,right _ y hy,bind,Option.bind_some]
    exact he

def invoke (p : Public m) (g : Graph n) (t : Table m) (sub : Subject n)
    (s : Face m) (w : World m) :=
  (expand t sub s).bind fun u => check p g u w
theorem stable (p : Public m) (g : Graph n) {a b : Table m} (e : extendsTable a b)
    {w v : World m} (inc : ∀ k c, w k c → v k c)
    (sub : Subject n) (s : Face m) (x : X n)
    (k : invoke p g a sub s w = some x) : invoke p g b sub s v = some x := by
  obtain ⟨u,hu,hx⟩ := Option.bind_eq_some_iff.mp k
  exact Option.bind_eq_some_iff.mpr ⟨u,expandStay e sub s u hu,extension p g u inc hx⟩

-- Sending the remaining obligations across a generalised boundary
-- preserves a check on the same graph, up to redundant qualifications.
theorem forwarding (p : Public m) (g : Graph n) (t : Table m)
    (sub : Subject n) (s : Face m) (w : World m) (u r : Fin n → Face m)
    (k : expand t sub s = some u) (h : ∀ i, same p (u i) (r i))
    (law : ∀ k, closed p (fun a => w k a = true)) :
    invoke p g t sub s w = check p g r w := by
  rw [invoke,k,Option.bind_some,forward p g u h w law]

-- Only after an independent eligibility decision at the owner's deadline.
-- No hard type, actual supply, request or eligible reception bound remains.
theorem wholeDefault (p : Public m) (s : Face m) :
    rank p s ≤ 3 ∧ arithmetic p s (rank p s) ∧
      ∀ j, arithmetic p s j → rank p s ≤ j := by
  refine ⟨?_,(exactRank ..).mp (Nat.le_refl _),fun j => (exactRank ..).mpr⟩
  unfold rank; split <;> grind

def book : Public 4 := ⟨[(1,0),(2,1)],0,1⟩
def tbl : Table 4 := fun h c =>
  if h == 0 && c == 3 then some ([2],[])
  else if h == 1 && c == 3 then some ([],[3]) else none
def box (x : Subject n) := Subject.node 0 x x
def marks (t : Table 4) (q : Subject 2) :=
  (expand t q [3]).map fun u => List.ofFn fun i => rank book (u i)
#guard marks tbl (box (.slot 0)) == some [3,0]
#guard marks tbl (.node 1 (.slot 0) (box (.slot 1))) == some [0,3]
#guard marks tbl (.slot 0) == some [0,0]
#guard marks tbl (.node 8 (.slot 0) (.slot 1)) == none
#guard rank book [] == 0
#guard rank book [0] == 1
#guard rank book [1] == 3
#guard rank book [2] == 3
end Conditions
end CallStudy
